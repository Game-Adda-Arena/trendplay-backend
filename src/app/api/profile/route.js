import { getAnonClient, getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireUser } from '@/lib/auth';
import { profileUpdateSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const auth = await requireUser(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'UNAUTHORIZED');

  const client = getAnonClient(auth.token);
  const [profileRes, statsRes, streaksRes] = await Promise.all([
    client.from('profiles').select('id, username, display_name, avatar_url, country_code, is_guest, bio, created_at').eq('id', auth.user.id).maybeSingle(),
    client.from('player_stats').select('games_played, games_won, total_score, best_score, best_time_ms, games(slug, title)').eq('user_id', auth.user.id),
    client.from('player_streaks').select('current_streak, longest_streak, last_completed_date, games(slug, title)').eq('user_id', auth.user.id)
  ]);

  if (profileRes.error) return errorResponse(request, 'Failed to fetch profile', 500, 'DB_ERROR');
  return jsonResponse(request, {
    profile: profileRes.data,
    stats: statsRes.data || [],
    streaks: streaksRes.data || []
  });
}

export async function PATCH(request) {
  const auth = await requireUser(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'UNAUTHORIZED');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, parsed.error.issues[0]?.message || 'Invalid profile update', 400);

  const client = getAnonClient(auth.token);
  if (parsed.data.username) {
    const { data: existingUser } = await client
      .from('profiles')
      .select('id')
      .eq('username', parsed.data.username)
      .neq('id', auth.user.id)
      .maybeSingle();
    if (existingUser) {
      return errorResponse(request, 'Username already taken — please choose another', 409, 'USERNAME_TAKEN');
    }
  }

  const upsertPayload = {
    id: auth.user.id,
    display_name: parsed.data.display_name || auth.user.user_metadata?.full_name || 'Arena Player',
    is_guest: Boolean(auth.user.is_anonymous),
    ...parsed.data
  };

  const { data, error } = await client
    .from('profiles')
    .upsert(upsertPayload, { onConflict: 'id' })
    .select('id, username, display_name, avatar_url, country_code, is_guest, bio')
    .single();

  if (error) {
    if (error.code === '23505') return errorResponse(request, 'Username already taken', 409, 'USERNAME_TAKEN');
    return errorResponse(request, 'Failed to update profile', 500, 'DB_ERROR');
  }
  return jsonResponse(request, { profile: data });
}

export async function DELETE(request) {
  const auth = await requireUser(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'UNAUTHORIZED');

  const userId = auth.user.id;
  const adminClient = isServiceRoleConfigured() ? getServiceClient() : getAnonClient(auth.token);

  await Promise.allSettled([
    adminClient.from('game_results').delete().eq('user_id', userId),
    adminClient.from('player_stats').delete().eq('user_id', userId),
    adminClient.from('player_streaks').delete().eq('user_id', userId),
    adminClient.from('user_shop_inventory').delete().eq('user_id', userId),
    adminClient.from('user_achievements').delete().eq('user_id', userId),
    adminClient.from('profiles').delete().eq('id', userId)
  ]);

  if (isServiceRoleConfigured()) {
    const { error: delAuthErr } = await adminClient.auth.admin.deleteUser(userId);
    if (delAuthErr) {
      return errorResponse(request, 'Profile data cleared, but auth user removal failed', 500, 'AUTH_DELETE_ERROR');
    }
  }

  return jsonResponse(request, { deleted: true });
}
