import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Growzenix SalesOS',
  description: 'Multi-tenant CRM, AI Sales Assistant and Automation Platform',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
