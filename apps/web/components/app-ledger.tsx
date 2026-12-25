import { AppFigures } from '@/components/app-figures';
import { Legend } from '@/components/legend';
import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import { PushStatus } from '@/components/push-status';
import { TimeChart } from '@/components/time-chart';
import { bucketName } from '@/lib/format-date';
import { type Period, withQuery } from '@/lib/period';
import type { Stats } from '@/lib/types';

interface Props {
  stats: Stats;
  period: Period;
  /** Les apps dont les envois sont suspendus. */
  paused: string[];
}

export function AppLedger({ stats, period, paused }: Props) {
  const by = bucketName[stats.period.bucket];
  return (
    <Panel
      title="Par app"
      description="Chaque app a sa propre échelle."
      aside={<Legend failures={`${by.charAt(0).toUpperCase()}${by.slice(1)} avec échec`} />}
    >
      <ul className="ledger">
        {stats.apps.map(({ id, totals, previous, series, firebaseProject }) => {
          return (
            <li key={id}>
              <div className="who">
                <h3>
                  <Link href={withQuery(`/apps/${id}`, { ...period })}>{id}</Link>
                </h3>
                <p>
                  {paused.includes(id) ? (
                    <span className="badge warning">Envois suspendus</span>
                  ) : (
                    <PushStatus project={firebaseProject} />
                  )}
                </p>
              </div>
              <TimeChart
                points={series}
                bucket={stats.period.bucket}
                series={['email', 'push']}
                label={`Envois par ${by} de ${id}`}
                markFailures
              />
              <AppFigures totals={totals} previous={previous} />
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
