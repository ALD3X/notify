import type { Metadata } from 'next';
import { AppAlerts } from '@/components/app-alerts';
import { AppTabs } from '@/components/app-tabs';
import { PageHeader } from '@/components/page';

type Props = LayoutProps<'/apps/[id]'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await params).id };
}

export default async function AppLayout({ params, children }: Props) {
  const { id } = await params;
  return (
    <>
      <PageHeader title={id} />
      <AppAlerts app={id} />
      <AppTabs app={id} />
      {children}
    </>
  );
}
