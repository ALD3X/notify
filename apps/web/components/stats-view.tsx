import { Link } from '@/components/link';
import type { ReactNode } from 'react';
import { bucketName, formatCount, formatPoint } from '@/lib/format';
import { isPreset, type Period, withQuery } from '@/lib/period';
import type { Point, Stats } from '@/lib/types';
import { CausesPanel } from './causes-panel';
import { ChannelPanels } from './channel-panels';
import { EventsPanel } from './events-panel';
import { HoursPanel } from './hours-panel';
import { Kpis, Legend } from './kpis';
import { Panel } from './page';
import { RouteMap } from './route-map';
import { SendTable } from './send-table';
import { Table } from './table';
import { TimeChart } from './time-chart';
import { UsersPanel } from './users-panel';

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

  const recent = (
    <Panel
      title="Derniers envois"
      aside={
        <Link href={withQuery(app ? `/apps/${app}/log` : '/log', { ...period })}>
          Ouvrir le journal
        </Link>
      }
    >
      {stats.recent.length ? (
        <SendTable
          sends={stats.recent}
          timezone={stats.timezone}
          label="Derniers envois"
          withApp={!app}
        />
      ) : (
        <p>Aucun message sur la période.</p>
      )}
    </Panel>
  );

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
        <details>
          <summary>Afficher les chiffres</summary>
          <Table label={`Chiffres par ${by}`}>
            <thead>
              <tr>
                <th>{by.charAt(0).toUpperCase() + by.slice(1)}</th>
                <th className="num">Email</th>
                <th className="num">Push</th>
                <th className="num">Échecs</th>
              </tr>
            </thead>
            <tbody>
              {points.toReversed().map((p) => (
                <tr key={p.at}>
                  <td>{formatPoint(p.at, bucket)}</td>
                  <td className="num">{formatCount(p.email)}</td>
                  <td className="num">{formatCount(p.push)}</td>
                  <td className="num">{formatCount(p.failed)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </details>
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
