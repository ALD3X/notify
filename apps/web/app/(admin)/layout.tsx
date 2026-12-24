import type { ReactNode } from 'react';
import { AppShell } from '@/components/app-shell';
import { getApps, getSession } from '@/lib/api';

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const [apps, { email }] = await Promise.all([getApps(), getSession()]);
  return (
    <AppShell apps={apps.map((app) => app.id)} email={email}>
      {children}
    </AppShell>
  );
}
