import type { ReactNode } from 'react';
import { CausesPanel } from '@/components/causes-panel';
import { ChannelPanels } from '@/components/channel-panels';
import { EventsPanel } from '@/components/events-panel';
import { HoursPanel } from '@/components/hours-panel';
import { Kpis } from '@/components/kpis';
import { Legend } from '@/components/legend';
import { Panel } from '@/components/page';
import { PointsTable } from '@/components/points-table';
import { RecentSends } from '@/components/recent-sends';
import { RouteMap } from '@/components/route-map';
import { TimeChart } from '@/components/time-chart';
import { UsersPanel } from '@/components/users-panel';
import { bucketName } from '@/lib/format-date';
import { isPreset, type Period } from '@/lib/period';
import type { Point, Stats } from '@/lib/types';

/** Additionne les courbes de plusieurs apps, qui ont toutes les mêmes points. */
const sum = (series: Point[][]): Point[] =>
  series[0].map((point, i) => ({
    at: point.at,
    email: series.reduce((total, s) => total + s[i].email, 0),
    push: series.reduce((total, s) => total + s[i].push, 0),
    failed: series.reduce((total, s) => total + s[i].failed, 0),
  }));

interface Props {
  stats: Stats;
  period: Period;
  /** Absent pour la vue d'ensemble. */
  app?: string;
  /** Panneau propre à la page, placé après les canaux. */
  children?: ReactNode;
}

/** Toutes les sections de KPI, communes à la vue d'ensemble et à la page d'une app. */
export function StatsView({ stats, period, app, children }: Props) {
  const { bucket } = stats.period;
  const points = sum(stats.apps.map((a) => a.series));
  const by = bucketName[bucket];
  const scope = app ?? 'toutes les apps';
  const live = isPreset(period, 'live');

  const recent = <RecentSends stats={stats} period={period} app={app} />;

  return (
    <>
      <Kpis {...stats} />
      <RouteMap events={stats.events} app={app} />

      <Panel title={`Envois par ${by}`} aside={<Legend />}>
        <TimeChart
          points={points}
          bucket={bucket}
          series={['email', 'push']}
          label={`Envois par ${by}, ${scope}`}
          axis
        />
        <div className="failed-points">
          <h3>Échecs par {by}</h3>
          <TimeChart
            points={points}
            bucket={bucket}
            series={['failed']}
            label={`Échecs par ${by}, ${scope}`}
            axis
          />
        </div>
        <PointsTable points={points} bucket={bucket} />
      </Panel>

      {live && recent}
      <ChannelPanels {...stats} />
      {children}
      <EventsPanel stats={stats} period={period} withApp={!app} />
      <HoursPanel hours={stats.hours} />
      <CausesPanel stats={stats} period={period} withApp={!app} />
      <UsersPanel stats={stats} period={period} withApp={!app} />
      {!live && recent}
    </>
  );
}
