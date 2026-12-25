import { AlertList } from '@/components/alert-list';
import { AutoRefresh } from '@/components/auto-refresh';
import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import { gapIn } from '@/lib/alert-rules';
import { getAlerting, getAlerts, getSession } from '@/lib/api';
import { formatClock } from '@/lib/format-date';

export default async function OpenAlertsPage() {
  const [{ rows }, { admin, timezone }] = await Promise.all([getAlerts(), getSession()]);
  const gap = admin ? gapIn(await getAlerting()) : null;
  const now = new Date().toISOString();
  // Les simples infos se rangent à part : elles n'attendent personne.
  const serious = rows.filter((alert) => alert.level !== 'log');
  const infos = rows.filter((alert) => alert.level === 'log');

  return (
    <>
      {gap && (
        <div className="notice">
          <p>
            {gap} <Link href="/alerts/settings">Ouvrir les moyens d&apos;alerte</Link>
          </p>
        </div>
      )}
      <Panel
        title="En cours"
        description="Repérées par le service, ou signalées par les apps."
        aside={<AutoRefresh seconds={15} readAt={now} clock={formatClock(now, timezone)} />}
      >
        {serious.length ? (
          <AlertList alerts={serious} timezone={timezone} />
        ) : (
          <p>Aucun problème en ce moment.</p>
        )}
      </Panel>
      {infos.length > 0 && (
        <Panel title="Infos">
          <AlertList alerts={infos} timezone={timezone} />
        </Panel>
      )}
    </>
  );
}
