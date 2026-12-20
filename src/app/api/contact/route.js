import { z } from 'zod';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { sendContactSupportEmail } from '@/lib/email';
import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';

const contactSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(160),
  subject: z.string().trim().min(3).max(120),
  message: z.string().trim().min(10).max(2000)
});

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function POST(request) {
  const rl = checkRateLimit(`contact:${getClientIp(request)}`, { limit: 5, windowMs: 600000 });
  if (!rl.allowed) return errorResponse(request, 'Too many messages sent. Please wait before trying again.', 429, 'RATE_LIMITED');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = contactSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(request, parsed.error.issues[0]?.message || 'Invalid contact form submission', 400);
  }

  let ticketId = null;
  if (isServiceRoleConfigured()) {
    try {
      const service = getServiceClient();
      const { data } = await service
        .from('content_reports')
        .insert({
          target_type: 'contact',
          target_id: parsed.data.subject,
          reason: `${parsed.data.subject}: ${parsed.data.message}`,
          email: parsed.data.email,
          source: 'contact',
          status: 'open'
        })
        .select('id')
        .single();
      ticketId = data?.id || null;
    } catch {
      // non-blocking
    }
  }

  const sent = await sendContactSupportEmail({
    senderName: parsed.data.name,
    senderEmail: parsed.data.email,
    subject: parsed.data.subject,
    message: parsed.data.message
  });

  if (!sent.ok && ticketId) {
    return jsonResponse(request, { sent: false, saved: true, id: ticketId, note: 'Ticket saved; email notification delayed.' }, { status: 201 });
  }
  if (!sent.ok) {
    return errorResponse(request, 'Support email delivery is temporarily unavailable. Please email gamepuzzleadda@gmail.com directly.', 503, sent.code || 'EMAIL_UNAVAILABLE');
  }

  return jsonResponse(request, { sent: true, saved: Boolean(ticketId), id: ticketId || sent.id }, { status: 201 });
}
