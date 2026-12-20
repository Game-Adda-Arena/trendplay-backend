import { getServiceClient } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { shopGrantCreateSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const auth = await requireAdmin(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  const url = new URL(request.url);
  const itemFilter = url.searchParams.get('item') || '';
  const userFilter = url.searchParams.get('user') || '';
  const activeOnly = url.searchParams.get('active') === '1';

  const service = getServiceClient();
  let query = service
    .from('shop_grants')
    .select('id, user_id, item_id, starts_at, expires_at, granted_by, note, source, seen_at, revoked_at, created_at, shop_items(name, category, games)')
    .order('created_at', { ascending: false })
    .limit(200);

  if (itemFilter) query = query.eq('item_id', itemFilter);
  if (userFilter) query = query.eq('user_id', userFilter);
  if (activeOnly) {
    query = query.is('revoked_at', null).gt('expires_at', new Date().toISOString());
  }

  const { data: grants, error } = await query;
  if (error) return errorResponse(request, 'Failed to fetch grants', 500, 'DB_ERROR');

  const userIds = Array.from(new Set((grants || []).flatMap((g) => [g.user_id, g.granted_by].filter(Boolean))));
  let profilesById = {};
  if (userIds.length > 0) {
    const { data: profs } = await service.from('profiles').select('id, username, display_name, email').in('id', userIds);
    for (const p of profs || []) profilesById[p.id] = p;
  }

  const enriched = (grants || []).map((g) => ({
    ...g,
    player: profilesById[g.user_id] || { id: g.user_id },
    granter: g.granted_by ? profilesById[g.granted_by] || { id: g.granted_by } : null
  }));

  return jsonResponse(request, { grants: enriched });
}

export async function POST(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = shopGrantCreateSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(request, parsed.error.issues[0]?.message || 'Invalid grant payload', 400);
  }

  const { itemId, days, note, autoEquip, target } = parsed.data;
  const service = getServiceClient();

  const { data: item } = await service.from('shop_items').select('id, category, status').eq('id', itemId).maybeSingle();
  if (!item || (item.status !== 'live' && item.status !== 'retired')) {
    return errorResponse(request, 'Item must exist and be live or retired to be granted.', 400, 'INVALID_ITEM');
  }

  const candidateIds = new Set(target.userIds || []);
  const skipped = [];

  if (target.usernames?.length) {
    const { data: byUser } = await service.from('profiles').select('id, username').in('username', target.usernames);
    const foundNames = new Set((byUser || []).map((p) => p.username));
    for (const p of byUser || []) candidateIds.add(p.id);
    for (const u of target.usernames) {
      if (!foundNames.has(u)) skipped.push({ target: u, reason: 'username_not_found' });
    }
  }

  if (target.emails?.length) {
    const { data: byEmail } = await service.from('profiles').select('id, email').in('email', target.emails);
    const foundEmails = new Set((byEmail || []).map((p) => p.email));
    for (const p of byEmail || []) candidateIds.add(p.id);
    for (const em of target.emails) {
      if (!foundEmails.has(em)) skipped.push({ target: em, reason: 'email_not_found' });
    }
  }

  if (target.cohort) {
    const sinceIso = new Date(Date.now() - target.cohort.days * 86400000).toISOString();
    if (target.cohort.type === 'joined_days') {
      const { data: profs } = await service.from('profiles').select('id').gte('created_at', sinceIso).limit(500);
      for (const p of profs || []) candidateIds.add(p.id);
    } else if (target.cohort.type === 'played_game' && target.cohort.gameSlug) {
      const { data: gRow } = await service.from('games').select('id').eq('slug', target.cohort.gameSlug).maybeSingle();
      if (gRow?.id) {
        const { data: attempts } = await service
          .from('game_attempts')
          .select('user_id')
          .eq('game_id', gRow.id)
          .gte('created_at', sinceIso)
          .limit(500);
        for (const a of attempts || []) if (a.user_id) candidateIds.add(a.user_id);
      }
    }
  }

  const targetList = Array.from(candidateIds).slice(0, 500);
  if (targetList.length === 0) {
    return jsonResponse(request, { granted: 0, extended: 0, skipped });
  }

  const { data: profiles } = await service.from('profiles').select('id, is_banned').in('id', targetList);
  const bannedSet = new Set((profiles || []).filter((p) => p.is_banned).map((p) => p.id));

  const now = Date.now();
  const addMs = days * 86400000;
  const maxExpires = now + 90 * 86400000;
  const source = targetList.length > 1 || target.cohort ? 'bulk' : 'admin';

  let granted = 0;
  let extended = 0;

  for (const uid of targetList) {
    if (bannedSet.has(uid)) {
      skipped.push({ target: uid, reason: 'banned' });
      continue;
    }

    const { data: existing } = await service
      .from('shop_grants')
      .select('id, expires_at')
      .eq('user_id', uid)
      .eq('item_id', itemId)
      .is('revoked_at', null)
      .maybeSingle();

    if (existing) {
      const baseMs = Math.max(now, new Date(existing.expires_at).getTime());
      const nextExp = new Date(Math.min(maxExpires, baseMs + addMs)).toISOString();
      const { error: updErr } = await service
        .from('shop_grants')
        .update({ expires_at: nextExp, note: note || null, granted_by: auth.user.id })
        .eq('id', existing.id);
      if (updErr) skipped.push({ target: uid, reason: updErr.message });
      else extended += 1;
    } else {
      const nextExp = new Date(now + addMs).toISOString();
      const { error: insErr } = await service.from('shop_grants').insert({
        user_id: uid,
        item_id: itemId,
        starts_at: new Date(now).toISOString(),
        expires_at: nextExp,
        granted_by: auth.user.id,
        note: note || null,
        source
      });
      if (insErr) skipped.push({ target: uid, reason: insErr.message });
      else granted += 1;
    }

    if (autoEquip && (item.category === 'marble' || item.category === 'board' || item.category === 'cardback')) {
      const { data: uc } = await service.from('user_cosmetics').select('equipped').eq('user_id', uid).maybeSingle();
      const eq = { ...(uc?.equipped || { marble: 'marble-neon', board: 'board-dark', cardback: 'jk-back-neon' }), [item.category]: itemId };
      await service.from('user_cosmetics').upsert({ user_id: uid, equipped: eq }, { onConflict: 'user_id' });
    }
  }

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'shop_grant.create',
    entityType: 'shop_grants',
    entityId: itemId,
    metadata: { itemId, days, granted, extended, skippedCount: skipped.length, note }
  });

  return jsonResponse(request, { granted, extended, skipped }, { status: 201 });
}
