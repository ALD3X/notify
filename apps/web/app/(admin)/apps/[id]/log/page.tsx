import { LogView } from '@/components/log-view';

export default async function AppLogPage({
  params,
  searchParams,
}: PageProps<'/apps/[id]/log'>) {
  const { id } = await params;
  return <LogView path={`/apps/${id}/log`} params={await searchParams} app={id} />;
}
