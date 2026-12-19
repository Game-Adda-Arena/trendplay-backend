const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
const ICON_URL = SUPABASE_URL
  ? `${SUPABASE_URL}/storage/v1/object/public/game-assets/icons/icon-192.png`
  : 'https://trendplay.online/icons/icon-192.png';

export const metadata = {
  title: 'TRENDPLAY API — Service Status',
  description: 'Server-side API gateway and live operational status for TRENDPLAY.',
  icons: {
    icon: ICON_URL,
    apple: ICON_URL
  }
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body
        style={{
          background: 'radial-gradient(circle at top center, rgba(255,46,166,0.12), transparent 48%), radial-gradient(circle at bottom right, rgba(0,229,255,0.10), transparent 45%), #07060B',
          color: '#F2F0E9',
          fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px'
        }}
      >
        {children}
      </body>
    </html>
  );
}
