import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import { SendTable } from '@/components/send-table';
import { type Period, withQuery } from '@/lib/period';
import type { Stats } from '@/lib/types';

interface Props {
  stats: Stats;
  period: Period;
  app?: string;
}

export function RecentSends({ stats, period, app }: Props) {
  return (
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
}
