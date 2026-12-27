import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Velzo — 1-Shop Trial',
  description: 'Customer, Owners, and Admin portals trial',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
