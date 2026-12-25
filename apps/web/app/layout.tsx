import '@fontsource-variable/inter';
import './styles/index.css';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: { default: 'Notifications', template: '%s, Notifications' },
  description: 'Statistiques et réglages des messages envoyés par app.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
