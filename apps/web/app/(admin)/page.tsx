import { Link } from '@/components/link';
import { Delta, Legend, PushStatus, sentOf } from '@/components/kpis';
import { PageHeader, Panel } from '@/components/page';
import { StatsView } from '@/components/stats-view';
import { TimeChart } from '@/components/time-chart';
import { Toolbar } from '@/components/toolbar';
import { getApps, getSession, getStats } from '@/lib/api';
import { bucketName, formatCount, formatDuration, formatShare, plural } from '@/lib/format';
import { comparedTo, readPeriod, withQuery } from '@/lib/period';

export default async function Overview({ searchParams }: PageProps<'/'>) {
  const period = readPeriod(await searchParams);
  const [result, { waitingAlerts, createApps }, apps] = await Promise.all([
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
    if (!createApps) {
      return (
        <>
          {header}
          <Panel title="Vous n'avez accès à aucune app">
            <p>Vos rôles ne montrent rien pour l&apos;instant. Demandez à un administrateur.</p>
          </Panel>
        </>
      );
    }
    return (
      <>
        {header}
        <Panel title="Aucune app pour l'instant">
          <p>
            Chaque app a sa clé d&apos;accès et ses messages. Commencez par en ajouter une.
          </p>
          <p className="actions">
            <Link href="/new-app" className="button">
              Ajouter une app
            </Link>
          </p>
        </Panel>
      </>
    );
  }

  const by = bucketName[stats.period.bucket];
  return (
    <>
      {header}
      {waitingAlerts > 0 && (
        <p className="waiting-alerts">
          {plural(waitingAlerts, 'alerte attend', 'alertes attendent')} quelqu&apos;un.{' '}
          <Link href="/alerts">{waitingAlerts < 2 ? "Voir l'alerte" : 'Voir les alertes'}</Link>
        </p>
      )}
      <Toolbar
        path="/"
        period={period}
        range={{ ...stats.period, timezone: stats.timezone }}
        at={stats.at}
        note={`Évolutions par rapport ${comparedTo(period)}`}
      />
      <StatsView stats={stats} period={period}>
        <Panel
          title="Par app"
          description="Chaque app a sa propre échelle."
          aside={<Legend failures={`${by.charAt(0).toUpperCase()}${by.slice(1)} avec échec`} />}
        >
          <ul className="ledger">
            {stats.apps.map(({ id, totals, previous, series, firebaseProject }) => {
              const sent = sentOf(totals);
              const failed = totals?.failed ?? 0;
              return (
                <li key={id}>
                  <div className="who">
                    <h3>
                      <Link href={withQuery(`/apps/${id}`, { ...period })}>{id}</Link>
                    </h3>
                    <p>
                      {apps.find((app) => app.id === id)?.paused ? (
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
                  <dl className="figures">
                    <div>
                      <dt>Envoyés</dt>
                      <dd>{formatCount(sent)}</dd>
                    </div>
                    <div>
                      <dt>Évolution</dt>
                      <dd>
                        <Delta now={sent} before={sentOf(previous)} />
                      </dd>
                    </div>
                    <div>
                      <dt>Réussite</dt>
                      <dd>{formatShare(sent, sent + failed)}</dd>
                    </div>
                    <div data-alert={failed > 0 || undefined}>
                      <dt>Échecs</dt>
                      <dd>{formatCount(failed)}</dd>
                    </div>
                    <div>
                      <dt>Délai médian</dt>
                      <dd>{formatDuration(totals?.median ?? null)}</dd>
                    </div>
                  </dl>
                </li>
              );
            })}
          </ul>
        </Panel>
      </StatsView>
    </>
  );
}
