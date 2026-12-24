import '@fontsource-variable/inter';
import './styles/base.css';
import './styles/shell.css';
import './styles/data.css';
import './styles/forms.css';
import './styles/accounts.css';
import './styles/alerts.css';
import './styles/assistant.css';
import './styles/public.css';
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
