import { isSupabaseConfigured, isServiceRoleConfigured } from '@/lib/supabase';
import { isEmailConfigured, getEmailLogoUrl } from '@/lib/email';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  const logoUrl = getEmailLogoUrl();
  const coreConnected = isSupabaseConfigured() && isServiceRoleConfigured();
  const servicesReady = isEmailConfigured();
  const allUp = coreConnected && servicesReady;

  const checks = [
    { label: 'API Gateway', state: 'UP', ok: true },
    { label: 'Platform Services', state: coreConnected ? 'CONNECTED' : 'STANDBY', ok: coreConnected },
    { label: 'Game & Daily Sync', state: allUp ? 'LIVE' : 'ONLINE', ok: coreConnected }
  ];

  return (
    <main
      style={{
        width: '100%',
        maxWidth: 520,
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
          gap: 14,
          marginBottom: 20
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <img
            src={logoUrl}
            alt="TRENDPLAY"
            width={144}
            height={40}
            style={{ display: 'block', width: 'auto', height: 40, objectFit: 'contain' }}
          />
          <span
            style={{
              fontSize: 13,
              fontWeight: 800,
              letterSpacing: '0.08em',
              color: '#F2F0E9'
            }}
          >
            TREND<span style={{ color: '#00E5FF' }}>PLAY</span>
          </span>
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '7px 14px',
            borderRadius: 999,
            background: coreConnected ? 'rgba(34, 197, 94, 0.14)' : 'rgba(255, 159, 28, 0.14)',
            border: `1px solid ${coreConnected ? 'rgba(34, 197, 94, 0.45)' : 'rgba(255, 159, 28, 0.45)'}`,
            color: coreConnected ? '#4ADE80' : '#FF9F1C',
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
              background: coreConnected ? '#22C55E' : '#FF9F1C',
              boxShadow: coreConnected ? '0 0 10px #22C55E' : '0 0 10px #FF9F1C'
            }}
          />
          {coreConnected ? 'All Servers Up' : 'Starting Up'}
        </div>
      </div>

      <p style={{ margin: '0 0 18px', color: '#B8B3C7', fontSize: 14, lineHeight: 1.55 }}>
        THINK FAST. PLAY SMART. OWN THE GAME. —{' '}
        <strong style={{ color: '#F2F0E9' }}>api.trendplay.online</strong> is live and connected.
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
              background: '#191626',
              border: '1px solid #2A243D',
              borderRadius: 12
            }}
          >
            <span style={{ fontSize: 14, fontWeight: 600, color: '#F2F0E9' }}>{item.label}</span>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: '0.08em',
                color: item.ok ? '#4ADE80' : '#FF9F1C',
                background: item.ok ? 'rgba(34, 197, 94, 0.12)' : 'rgba(255, 159, 28, 0.12)',
                border: `1px solid ${item.ok ? 'rgba(34, 197, 94, 0.3)' : 'rgba(255, 159, 28, 0.3)'}`,
                padding: '4px 10px',
                borderRadius: 999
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
          borderTop: '1px solid #2A243D',
          fontSize: 13
        }}
      >
        <a href="/api/health" style={{ color: '#00E5FF', textDecoration: 'none', fontWeight: 600 }}>
          Health Status →
        </a>
        <a href="https://trendplay.online" style={{ color: '#FF2EA6', textDecoration: 'none', fontWeight: 600 }}>
          Open TRENDPLAY →
        </a>
      </div>
    </main>
  );
}
