export const metadata = {
  title: 'GAMEADDA ARENA API',
  description: 'Server-side API service for GAMEADDA ARENA.'
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body style={{ background: '#080909', color: '#F2F0E9', fontFamily: 'system-ui, sans-serif', margin: 0, padding: '2rem' }}>
        {children}
      </body>
    </html>
  );
}
