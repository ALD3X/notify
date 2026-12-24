import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AlertTabs } from '@/components/alert-tabs';
import { PageHeader } from '@/components/page';
import { getSession } from '@/lib/api';

export const metadata: Metadata = { title: 'Alertes' };

export default async function AlertsLayout({ children }: { children: ReactNode }) {
  const { admin } = await getSession();
  return (
    <>
      <PageHeader title="Alertes" />
      <AlertTabs admin={admin} />
      {children}
    </>
  );
}
