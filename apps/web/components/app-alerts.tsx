import { Link } from '@/components/link';
import { getAlerts } from '@/lib/api';
import { levelOf } from '@/lib/alerts';
import { keepQuotes } from '@/lib/format';

/** En haut des pages d'une app : ce qui ne va pas en ce moment. Les simples infos n'y sont pas. */
export async function AppAlerts({ app }: { app: string }) {
  const alerts = (await getAlerts({ app })).rows.filter((alert) => alert.level !== 'log');
  if (!alerts.length) return null;
  return (
    <ul className="app-alerts" aria-label="Alertes en cours">
      {alerts.slice(0, 3).map((alert) => (
        <li key={alert.id}>
          <span className={levelOf(alert.level).badge}>{levelOf(alert.level).name}</span>
          <Link href={`/alerts/${alert.id}`}>{keepQuotes(alert.title)}</Link>
        </li>
      ))}
      {alerts.length > 3 && (
        <li>
          <Link href="/alerts">Et {alerts.length - 3} de plus</Link>
        </li>
      )}
    </ul>
  );
}
