import { AlertList } from '@/components/alert-list';
import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import { getAlerts, getSession } from '@/lib/api';

export default async function PastAlertsPage({ searchParams }: PageProps<'/alerts/past'>) {
  const { before } = await searchParams;
  const [{ rows, next }, { timezone }] = await Promise.all([
    getAlerts({ state: 'resolved', before: typeof before === 'string' ? before : undefined }),
    getSession(),
  ]);
  return (
    <Panel title="Passées" description="Les dernières fermées d'abord. Elles sont gardées un an.">
      {rows.length ? (
        <AlertList alerts={rows} timezone={timezone} />
      ) : (
        <p>Aucune alerte fermée pour l&apos;instant.</p>
      )}
      {(before || next) && (
        <nav className="pages" aria-label="Pages des alertes passées">
          {before && <Link href="/alerts/past">Les plus récentes</Link>}
          {next && <Link href={`/alerts/past?before=${next}`}>Les 50 suivantes</Link>}
        </nav>
      )}
    </Panel>
  );
}
