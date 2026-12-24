import { AlertActions } from '@/components/alert-actions';
import { AlertStatus } from '@/components/alert-list';
import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import { Table } from '@/components/table';
import { deliveryName, levelOf } from '@/lib/alerts';
import { getAlert, getSession } from '@/lib/api';
import { formatExact } from '@/lib/format';
import { withQuery } from '@/lib/period';
import type { AlertDelivery } from '@/lib/types';

const viaName = { email: 'Email', push: 'Push', channel: 'Salon' };

function State({ delivery }: { delivery: AlertDelivery }) {
  if (delivery.sentAt) return <span className="badge success">Parti</span>;
  if (!delivery.error) return <span className="badge info">En attente</span>;
  return (
    <>
      <span className="badge error">Échec</span>
      <small>{delivery.error}</small>
    </>
  );
}

export default async function AlertPage({ params }: PageProps<'/alerts/[id]'>) {
  const [alert, { admin, timezone }] = await Promise.all([
    getAlert((await params).id),
    getSession(),
  ]);
  const level = levelOf(alert.level);
  // Une alerte du service sur une app vient de ses envois : le journal en dit plus.
  const log = alert.app && !alert.reported && !alert.resolvedAt;

  return (
    <>
      <Panel
        title={alert.title}
        description={<AlertStatus alert={alert} timezone={timezone} />}
        aside={<span className={level.badge}>{level.name}</span>}
      >
        {alert.detail && <p className="detail">{alert.detail}</p>}
        {log && (
          <p>
            <Link
              href={withQuery(`/apps/${alert.app}/log`, { period: 'today', state: 'failed' })}
            >
              Voir les échecs du jour dans le journal
            </Link>
          </p>
        )}
        <AlertActions alert={alert} />
        {alert.canChange && !alert.resolvedAt && !alert.reported && (
          <p className="hint">
            Elle se ferme toute seule une fois le problème réglé. Si vous la fermez avant, elle se
            rouvrira.
          </p>
        )}
      </Panel>
      <Panel title="Qui a été prévenu">
        {alert.deliveries.length ? (
          <Table label="Messages envoyés" className="rows">
            <thead>
              <tr>
                <th>Destinataire</th>
                <th>Moyen</th>
                <th>Message</th>
                <th>Date</th>
                <th>État</th>
              </tr>
            </thead>
            <tbody>
              {alert.deliveries.map((d, i) => (
                <tr key={i}>
                  <td data-main>{d.target}</td>
                  <td>{viaName[d.via]}</td>
                  <td>{deliveryName[d.kind]}</td>
                  <td className="nowrap">{formatExact(d.sentAt ?? d.createdAt, timezone)}</td>
                  <td>
                    <State delivery={d} />
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <p>
            Personne pour l&apos;instant.{' '}
            {admin && <Link href="/alerts/rules">Choisir qui prévenir</Link>}
          </p>
        )}
      </Panel>
    </>
  );
}
