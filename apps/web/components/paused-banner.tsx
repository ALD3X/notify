import { PausedActions } from '@/components/paused-actions';
import { getApp, getApps } from '@/lib/api';
import { plural } from '@/lib/format';
import { formatMoment } from '@/lib/format-date';

/** En haut de toutes les pages d'une app suspendue : on ne doit pas pouvoir l'oublier. */
export async function PausedBanner({ app: id }: { app: string }) {
  const paused = (await getApps()).find((app) => app.id === id)?.paused;
  if (!paused) return null;
  const { pausedAt, pausedBy, waiting, timezone, rights } = await getApp(id);
  if (!pausedAt) return null; // reprise à l'instant
  const by = pausedBy ? `par ${pausedBy}` : 'car leur limite est dépassée';
  return (
    <section className="paused" aria-label="Envois suspendus">
      <div>
        <strong>
          Envois suspendus le {formatMoment(pausedAt, timezone)} {by}
        </strong>
        <p>
          {waiting
            ? `${plural(waiting, 'message attend', 'messages attendent')} la reprise.`
            : 'Aucun message en attente.'}
        </p>
      </div>
      {rights.write && <PausedActions app={id} waiting={waiting} />}
    </section>
  );
}
