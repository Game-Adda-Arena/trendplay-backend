import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireUser } from '@/lib/auth';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { supportReportSchema } from '@/lib/validation';
import { sendContactSupportEmail } from '@/lib/email';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function POST(request) {
  const rl = checkRateLimit(`reports:${getClientIp(request)}`, { limit: 5, windowMs: 600000 });
  if (!rl.allowed) {
    return errorResponse(request, 'Too many reports sent. Please wait a few minutes before trying again.', 429, 'RATE_LIMITED');
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = supportReportSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(request, parsed.error.issues[0]?.message || 'Invalid report payload', 400);
  }

  // Honeypot trap
  if (parsed.data.hp && parsed.data.hp.trim().length > 0) {
    return jsonResponse(request, { ok: true, id: 'accepted' }, { status: 201 });
  }

  const authRes = await requireUser(request).catch(() => ({ user: null }));
  const user = authRes?.user || null;
  const userAgent = request.headers.get('user-agent') || '';
  let ticketId = `RPT-${Date.now().toString(36).toUpperCase()}`;

  if (isServiceRoleConfigured()) {
    try {
      const service = getServiceClient();
      let gameId = null;
      if (parsed.data.gameSlug) {
        const { data: g } = await service.from('games').select('id').eq('slug', parsed.data.gameSlug).maybeSingle();
        gameId = g?.id || null;
      }
      const { data, error } = await service
        .from('content_reports')
        .insert({
          reporter_user_id: user?.id || null,
          target_type: parsed.data.type,
          target_id: parsed.data.gameSlug || parsed.data.source || 'site',
          game_id: gameId,
          reason: parsed.data.message,
          email: parsed.data.email || user?.email || null,
          page_url: parsed.data.pageUrl || null,
          user_agent: userAgent.slice(0, 300),
          source: parsed.data.source || 'footer',
          game_slug: parsed.data.gameSlug || null,
          status: 'open'
        })
        .select('id')
        .single();
      if (!error && data?.id) ticketId = data.id;
    } catch {
      // still attempt email
    }
  }

  await sendContactSupportEmail({
    senderName: user?.email || parsed.data.email || 'TRENDPLAY Player',
    senderEmail: parsed.data.email || user?.email || 'noreply@trendplay.online',
    subject: `[${parsed.data.source.toUpperCase()} / ${parsed.data.type}] ${parsed.data.gameSlug || 'Site Report'} (#${ticketId})`,
    message: `${parsed.data.message}\n\nPage: ${parsed.data.pageUrl || 'N/A'}\nGame: ${parsed.data.gameSlug || 'N/A'}\nTicket: ${ticketId}`
  }).catch(() => {});

  return jsonResponse(request, { ok: true, id: ticketId }, { status: 201 });
}
