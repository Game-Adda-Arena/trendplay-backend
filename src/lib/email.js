import { logEvent } from './logger.js';

const RESEND_API_URL = 'https://api.resend.com/emails';

export function isEmailConfigured() {
  return Boolean(process.env.RESEND_API_KEY);
}

export function getEmailConfig() {
  return {
    from: process.env.RESEND_FROM_EMAIL || 'TRENDPLAY <noreply@trendplay.online>',
    supportTo: process.env.SUPPORT_EMAIL || 'gamepuzzleadda@gmail.com'
  };
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function getEmailLogoUrl() {
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
  if (base) {
    return `${base}/storage/v1/object/public/game-assets/brand/trendplay-logo.png`;
  }
  return 'https://trendplay.online/brand/trendplay-logo.png';
}

export function renderTrendPlayEmailHtml({ heading, bodyLines, ctaLabel = null, ctaUrl = null }) {
  const safeHeading = escapeHtml(heading);
  const logoUrl = escapeHtml(getEmailLogoUrl());
  const paragraphs = bodyLines.map((l) => `<p style="margin:0 0 12px;color:#E5E2DC;line-height:1.6;">${escapeHtml(l)}</p>`).join('');
  const ctaBlock =
    ctaLabel && ctaUrl
      ? `<p style="margin:20px 0;"><a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:12px 22px;background:#FF2EA6;color:#FFFFFF;font-weight:700;text-decoration:none;border-radius:10px;">${escapeHtml(ctaLabel)}</a></p>`
      : '';

  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#07060B;font-family:Inter,system-ui,-apple-system,sans-serif;color:#F2F0E9;">
    <div style="max-width:560px;margin:0 auto;background:#110F1A;border:1px solid #2A243D;border-radius:16px;padding:28px;">
      <table role="presentation" style="width:100%;border-collapse:collapse;margin-bottom:18px;">
        <tr>
          <td style="vertical-align:middle;">
            <img src="${logoUrl}" alt="TRENDPLAY" width="160" style="display:block;max-width:160px;height:auto;border:0;" />
          </td>
        </tr>
      </table>
      <div style="font-size:11px;color:#FF9F1C;letter-spacing:0.14em;text-transform:uppercase;margin-bottom:18px;">
        THINK FAST. PLAY SMART. OWN THE GAME.
      </div>
      <h1 style="font-size:20px;margin:0 0 14px;color:#F2F0E9;">${safeHeading}</h1>
      ${paragraphs}
      ${ctaBlock}
      <hr style="border:none;border-top:1px solid #2A243D;margin:22px 0 14px;" />
      <p style="margin:0;font-size:12px;color:#9D97B0;">
        TRENDPLAY · Casual Browser Gaming · https://trendplay.online
      </p>
    </div>
  </body>
</html>`;
}

export async function sendTransactionalEmail({ to, subject, html, text, replyTo = null, tag = 'transactional' }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return { ok: false, error: 'RESEND_API_KEY is not configured', code: 'EMAIL_UNCONFIGURED' };
  }

  const { from } = getEmailConfig();
  const payload = {
    from,
    to: Array.isArray(to) ? to : [to],
    subject,
    html,
    text,
    ...(replyTo ? { reply_to: replyTo } : {})
  };

  try {
    const res = await fetch(RESEND_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      logEvent('warn', 'email_send_failed', { tag, status: res.status, name: data?.name || 'resend_error' });
      return { ok: false, error: data?.message || 'Email delivery failed', code: 'EMAIL_DELIVERY_FAILED', status: res.status };
    }

    logEvent('info', 'email_sent', { tag, messageId: data?.id || null });
    return { ok: true, id: data?.id || null };
  } catch (err) {
    logEvent('error', 'email_send_exception', { tag, message: err.message });
    return { ok: false, error: 'Email service unavailable', code: 'EMAIL_UNAVAILABLE' };
  }
}

export async function sendContactSupportEmail({ senderName, senderEmail, subject, message }) {
  const { supportTo } = getEmailConfig();
  const html = renderTrendPlayEmailHtml({
    heading: `Support Message: ${subject}`,
    bodyLines: [
      `From: ${senderName} (${senderEmail})`,
      `Message:`,
      message
    ]
  });
  const text = `TRENDPLAY Support\nFrom: ${senderName} <${senderEmail}>\nSubject: ${subject}\n\n${message}`;
  return sendTransactionalEmail({
    to: supportTo,
    subject: `[TRENDPLAY Support] ${subject}`,
    html,
    text,
    replyTo: senderEmail,
    tag: 'contact_support'
  });
}

export async function sendAccountWelcomeEmail({ toEmail, displayName }) {
  const html = renderTrendPlayEmailHtml({
    heading: 'Your TrendPlay Account is Linked',
    bodyLines: [
      `Welcome, ${displayName || 'Player'}! Your optional TrendPlay cloud account is now connected.`,
      'Your verified daily streaks, achievements, and multiplayer stats will sync across devices.'
    ],
    ctaLabel: 'Open TrendPlay',
    ctaUrl: 'https://trendplay.online/profile'
  });
  return sendTransactionalEmail({
    to: toEmail,
    subject: 'Welcome to TRENDPLAY — Cloud Account Linked',
    html,
    text: `Welcome to TRENDPLAY, ${displayName || 'Player'}! Visit https://trendplay.online/profile to view your synced stats.`,
    tag: 'account_welcome'
  });
}

export async function sendPasswordResetNotification({ toEmail, resetUrl }) {
  const html = renderTrendPlayEmailHtml({
    heading: 'Reset Your TrendPlay Password',
    bodyLines: [
      'A password reset was requested for your TrendPlay account.',
      'Use the button below to choose a new password. If you did not request this, you can safely ignore this email.'
    ],
    ctaLabel: 'Reset Password',
    ctaUrl: resetUrl
  });
  return sendTransactionalEmail({
    to: toEmail,
    subject: 'TRENDPLAY — Password Reset Request',
    html,
    text: `Reset your TRENDPLAY password: ${resetUrl}`,
    tag: 'password_reset'
  });
}

export async function sendAdminInviteNotification({ toEmail, role, actionUrl }) {
  const html = renderTrendPlayEmailHtml({
    heading: 'TRENDPLAY Admin Console Access',
    bodyLines: [
      `You have been granted ${role} access to the TRENDPLAY Admin Console.`,
      'Use the link below to set your password and sign in.'
    ],
    ctaLabel: 'Open Admin Console',
    ctaUrl: actionUrl
  });
  return sendTransactionalEmail({
    to: toEmail,
    subject: 'TRENDPLAY Admin — Account Setup',
    html,
    text: `TRENDPLAY Admin Console (${role}): ${actionUrl}`,
    tag: 'admin_invite'
  });
}
