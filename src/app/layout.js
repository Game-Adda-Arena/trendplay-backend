export const metadata = {
  title: 'TRENDPLAY API',
  description: 'Server-side API service for TRENDPLAY.'
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body style={{ background: '#07060B', color: '#F6F3EE', fontFamily: 'system-ui, sans-serif', margin: 0, padding: '2rem' }}>
        {children}
      </body>
    </html>
  );
}
