import { getAnonClient, isSupabaseConfigured, isServiceRoleConfigured } from '@/lib/supabase';
import { isEmailConfigured } from '@/lib/email';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const logoUrl = '/brand/trendplay-logo.png';
  const coreConnected = isSupabaseConfigured() && isServiceRoleConfigured();
  const servicesReady = isEmailConfigured();
  let dbPingOk = false;
  let latencyMs = null;

  if (isSupabaseConfigured()) {
    const t0 = Date.now();
    try {
      const { error } = await getAnonClient().from('games').select('id').limit(1);
      if (!error) {
        dbPingOk = true;
        latencyMs = Date.now() - t0;
      }
    } catch {
      dbPingOk = false;
    }
  }

  const allHealthy = coreConnected && dbPingOk;
  const checks = [
    { label: 'API Gateway', detail: 'Next.js Edge/Node Router', state: 'OPERATIONAL', ok: true },
    { label: 'Supabase Database', detail: latencyMs !== null ? `Live ping ${latencyMs} ms` : 'Connection check', state: dbPingOk ? 'CONNECTED' : 'DEGRADED', ok: dbPingOk },
    { label: 'Multiplayer & Daily Engine', detail: 'Rooms, Leaderboards & Shop APIs', state: coreConnected ? 'LIVE' : 'STANDBY', ok: coreConnected },
    { label: 'Support & Mailer', detail: 'Reports & Contact alerts', state: servicesReady ? 'READY' : 'FALLBACK', ok: servicesReady || coreConnected }
  ];

  return (
    <main
      style={{
        width: '100%',
        maxWidth: 560,
        background: 'linear-gradient(160deg, rgba(22, 18, 36, 0.96), rgba(10, 8, 18, 0.98))',
        border: '1px solid rgba(255, 255, 255, 0.14)',
        borderRadius: 22,
        padding: '28px 24px',
        boxShadow: '0 24px 64px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.08)'
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 14,
          marginBottom: 18
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <img
            src={logoUrl}
            alt="TRENDPLAY"
            width={144}
            height={40}
            style={{ display: 'block', width: 'auto', height: 38, objectFit: 'contain' }}
          />
          <div>
            <div style={{ fontSize: 14, fontWeight: 800, letterSpacing: '0.08em', color: '#F2F0E9' }}>
              TREND<span style={{ color: '#00E5FF' }}>PLAY</span> API
            </div>
            <div style={{ fontSize: 11, color: '#9D97B0' }}>api.trendplay.online</div>
          </div>
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '7px 14px',
            borderRadius: 999,
            background: allHealthy ? 'rgba(34, 197, 94, 0.14)' : 'rgba(255, 159, 28, 0.14)',
            border: `1px solid ${allHealthy ? 'rgba(34, 197, 94, 0.45)' : 'rgba(255, 159, 28, 0.45)'}`,
            color: allHealthy ? '#4ADE80' : '#FF9F1C',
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
              background: allHealthy ? '#22C55E' : '#FF9F1C',
              boxShadow: allHealthy ? '0 0 10px #22C55E' : '0 0 10px #FF9F1C'
            }}
          />
          {allHealthy ? 'All Systems Operational' : 'Degraded'}
        </div>
      </div>

      <p style={{ margin: '0 0 18px', color: '#B8B3C7', fontSize: 13.5, lineHeight: 1.55 }}>
        Real-time game engine, daily puzzle verification, shop catalog, and leaderboard APIs.
      </p>

      <div style={{ display: 'grid', gap: 10, marginBottom: 20 }}>
        {checks.map((item) => (
          <div
            key={item.label}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '12px 14px',
              background: 'rgba(255, 255, 255, 0.04)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              borderRadius: 12
            }}
          >
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: '#F2F0E9' }}>{item.label}</div>
              <div style={{ fontSize: 11.5, color: '#9D97B0', marginTop: 2 }}>{item.detail}</div>
            </div>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: '0.08em',
                color: item.ok ? '#4ADE80' : '#FF9F1C',
                background: item.ok ? 'rgba(34, 197, 94, 0.12)' : 'rgba(255, 159, 28, 0.12)',
                border: `1px solid ${item.ok ? 'rgba(34, 197, 94, 0.3)' : 'rgba(255, 159, 28, 0.3)'}`,
                padding: '4px 10px',
                borderRadius: 999,
                flexShrink: 0
              }}
            >
              {item.state}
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
          borderTop: '1px solid rgba(255, 255, 255, 0.1)',
          fontSize: 13
        }}
      >
        <a href="/api/health" style={{ color: '#00E5FF', textDecoration: 'none', fontWeight: 600 }}>
          JSON Health Endpoint (/api/health) →
        </a>
        <a href="https://www.trendplay.online" style={{ color: '#FF2EA6', textDecoration: 'none', fontWeight: 600 }}>
          Open TRENDPLAY →
        </a>
      </div>
    </main>
  );
}
