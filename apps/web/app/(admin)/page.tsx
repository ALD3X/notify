import { AppLedger } from '@/components/app-ledger';
import { NoApp } from '@/components/no-app';
import { PageHeader, Panel } from '@/components/page';
import { StatsView } from '@/components/stats-view';
import { Toolbar } from '@/components/toolbar';
import { getApps, getSession } from '@/lib/api';
import { getStats } from '@/lib/api-log';
import { comparedTo, readPeriod } from '@/lib/period';

export default async function Overview({ searchParams }: PageProps<'/'>) {
  const period = readPeriod(await searchParams);
  const [result, { createApps }, apps] = await Promise.all([
    getStats(period),
    getSession(),
    getApps(),
  ]);
  const header = <PageHeader title="Vue d'ensemble" />;

  if (!result.ok) {
    return (
      <>
        {header}
        <Toolbar path="/" period={period} />
        <Panel title="Période refusée">
          <p>{result.error}</p>
        </Panel>
      </>
    );
  }

  const stats = result.data;
  if (!stats.apps.length) {
    return (
      <>
        {header}
        <NoApp canCreate={createApps} />
      </>
    );
  }

  const paused = apps.filter((app) => app.paused).map(({ id }) => id);
  return (
    <>
      {header}
      <Toolbar
        path="/"
        period={period}
        range={{ ...stats.period, timezone: stats.timezone }}
        at={stats.at}
        note={`Comparé ${comparedTo(period)}`}
      />
      <StatsView stats={stats} period={period}>
        <AppLedger stats={stats} period={period} paused={paused} />
      </StatsView>
    </>
  );
}
