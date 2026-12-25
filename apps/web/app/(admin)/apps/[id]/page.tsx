import { notFound } from 'next/navigation';
import { Panel } from '@/components/page';
import { StatsView } from '@/components/stats-view';
import { Toolbar } from '@/components/toolbar';
import { getStats } from '@/lib/api';
import { comparedTo, readPeriod } from '@/lib/period';

export default async function AppStatistics({
  params,
  searchParams,
}: PageProps<'/apps/[id]'>) {
  const { id } = await params;
  const period = readPeriod(await searchParams);
  const result = await getStats(period, id);
  const path = `/apps/${id}`;

  if (!result.ok) {
    return (
      <>
        <Toolbar path={path} period={period} />
        <Panel title="Période refusée">
          <p>{result.error}</p>
        </Panel>
      </>
    );
  }
  const stats = result.data;
  if (!stats.apps.length) notFound();

  return (
    <>
      <Toolbar
        path={path}
        period={period}
        range={{ ...stats.period, timezone: stats.timezone }}
        at={stats.at}
        note={`Évolutions par rapport ${comparedTo(period)}`}
      />
      <StatsView stats={stats} period={period} app={id} />
    </>
  );
}
