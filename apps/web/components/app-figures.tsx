import { Delta } from '@/components/delta';
import { sentOf } from '@/components/rates';
import { formatCount, formatDuration, formatShare } from '@/lib/format';
import type { AppStats } from '@/lib/types';

type Props = Pick<AppStats, 'totals' | 'previous'>;

/** Les chiffres d'une app, sur la vue d'ensemble. */
export function AppFigures({ totals, previous }: Props) {
  const sent = sentOf(totals);
  const failed = totals?.failed ?? 0;
  return (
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
  );
}
