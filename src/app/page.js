import { isSupabaseConfigured, isServiceRoleConfigured } from '@/lib/supabase';
import { isEmailConfigured, getEmailLogoUrl } from '@/lib/email';
import { getIstDateString } from '@/lib/ist';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  const logoUrl = getEmailLogoUrl();
  const istDate = getIstDateString();
  const dbReady = isSupabaseConfigured() && isServiceRoleConfigured();
  const emailReady = isEmailConfigured();
  const tmdbReady = Boolean(process.env.TMDB_API_READ_ACCESS_TOKEN || process.env.TMDB_API_KEY);
  const allOperational = dbReady && emailReady && tmdbReady;

  const services = [
    { name: 'API Gateway & Edge Security', detail: 'Rate limiting, CORS & anti-cheat active', ok: true },
    { name: 'Supabase Database & Auth', detail: 'PostgreSQL, RLS & Realtime', ok: dbReady },
    { name: 'Daily Puzzle Engine (IST)', detail: `Active cycle: ${istDate} (Asia/Kolkata)`, ok: dbReady },
    { name: 'Transactional Email (Resend)', detail: 'Support & account notifications', ok: emailReady },
    { name: 'TMDB Film Link Service', detail: 'Movie metadata & credits cache', ok: tmdbReady }
  ];

  return (
    <main
      style={{
        width: '100%',
        maxWidth: 640,
        background: '#110F1A',
        border: '1px solid #2A243D',
        borderRadius: 20,
        padding: '28px 24px',
        boxShadow: '0 24px 60px rgba(0, 0, 0, 0.55)'
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          marginBottom: 22
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <img
            src={logoUrl}
            alt="TRENDPLAY"
            width={156}
            height={44}
            style={{ display: 'block', width: 'auto', height: 42, objectFit: 'contain' }}
          />
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
              color: '#00E5FF',
              background: 'rgba(0, 229, 255, 0.1)',
              border: '1px solid rgba(0, 229, 255, 0.3)',
              padding: '4px 10px',
              borderRadius: 999
            }}
          >
            API GATEWAY
          </span>
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '7px 14px',
            borderRadius: 999,
            background: allOperational ? 'rgba(34, 197, 94, 0.14)' : 'rgba(255, 159, 28, 0.14)',
            border: `1px solid ${allOperational ? 'rgba(34, 197, 94, 0.45)' : 'rgba(255, 159, 28, 0.45)'}`,
            color: allOperational ? '#4ADE80' : '#FF9F1C',
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: '0.06em',
            textTransform: 'uppercase'
          }}
        >
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: allOperational ? '#22C55E' : '#FF9F1C',
              boxShadow: allOperational ? '0 0 10px #22C55E' : '0 0 10px #FF9F1C'
            }}
          />
          {allOperational ? 'All Servers Up' : 'Core API Online'}
        </div>
      </div>

      <p style={{ margin: '0 0 20px', color: '#B8B3C7', fontSize: 14, lineHeight: 1.55 }}>
        THINK FAST. PLAY SMART. OWN THE GAME. — Live backend service status for{' '}
        <strong style={{ color: '#F2F0E9' }}>api.trendplay.online</strong>.
      </p>

      <div style={{ display: 'grid', gap: 10, marginBottom: 22 }}>
        {services.map((svc) => (
          <div
            key={svc.name}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '12px 14px',
              background: '#191626',
              border: '1px solid #2A243D',
              borderRadius: 12
            }}
          >
            <div>
              <div style={{ fontSize: 14, fontWeight: 600, color: '#F2F0E9' }}>{svc.name}</div>
              <div style={{ fontSize: 12, color: '#9D97B0', marginTop: 2 }}>{svc.detail}</div>
            </div>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: '0.08em',
                color: svc.ok ? '#4ADE80' : '#FF9F1C',
                background: svc.ok ? 'rgba(34, 197, 94, 0.12)' : 'rgba(255, 159, 28, 0.12)',
                border: `1px solid ${svc.ok ? 'rgba(34, 197, 94, 0.3)' : 'rgba(255, 159, 28, 0.3)'}`,
                padding: '4px 10px',
                borderRadius: 999,
                whiteSpace: 'nowrap'
              }}
            >
              {svc.ok ? 'ONLINE' : 'STANDBY'}
            </span>
          </div>
        ))}
      </div>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          paddingTop: 14,
          borderTop: '1px solid #2A243D',
          fontSize: 13
        }}
      >
        <a
          href="/api/health"
          style={{
            color: '#00E5FF',
            textDecoration: 'none',
            fontWeight: 600
          }}
        >
          JSON Health Endpoint →
        </a>
        <a
          href="https://trendplay.online"
          style={{
            color: '#FF2EA6',
            textDecoration: 'none',
            fontWeight: 600
          }}
        >
          Open TRENDPLAY →
        </a>
      </div>
    </main>
  );
}
