import type { Metadata } from 'next';
import { LogView } from '@/components/log-view';
import { PageHeader } from '@/components/page';
import { getApps } from '@/lib/api';

export const metadata: Metadata = { title: 'Journal' };

export default async function LogPage({ searchParams }: PageProps<'/log'>) {
  const apps = await getApps();
  return (
    <>
      <PageHeader title="Journal" />
      <LogView path="/log" params={await searchParams} apps={apps.map((a) => a.id)} />
    </>
  );
}
