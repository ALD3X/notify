import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { AdminTabs } from '@/components/admin-tabs';
import { PageHeader } from '@/components/page';
import { getSession } from '@/lib/api';

export const metadata: Metadata = { title: 'Personnes et rôles' };

export default async function AdministrationLayout({ children }: { children: ReactNode }) {
  if (!(await getSession()).admin) notFound();
  return (
    <>
      <PageHeader title="Personnes et rôles" />
      <AdminTabs />
      {children}
    </>
  );
}
