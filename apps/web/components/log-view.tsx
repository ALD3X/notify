import { LogFilterForm } from '@/components/log-filters';
import { LogPages } from '@/components/log-pages';
import { Panel } from '@/components/page';
import { ResendAll } from '@/components/resend';
import { SendTable } from '@/components/send-table';
import { Toolbar } from '@/components/toolbar';
import { getApps } from '@/lib/api';
import { getLog, type LogFilters } from '@/lib/api-log';
import { type Params, readPeriod } from '@/lib/period';

interface Props {
  path: string;
  params: Params;
  /** Journal d'une seule app. */
  app?: string;
  /** Apps à proposer dans le filtre. */
  apps?: string[];
}

export async function LogView({ path, params, app, apps }: Props) {
  const period = readPeriod(params);
  const text = (name: string) => {
    const value = params[name];
    return typeof value === 'string' && value ? value.trim() : undefined;
  };
  const filters: LogFilters = {
    app: app ?? text('app'),
    event: text('event'),
    channel: text('channel'),
    state: text('state'),
    search: text('search'),
  };
  const before = text('before');
  // L'app d'une page « Journal » d'app est dans l'adresse, pas dans les filtres.
  const keep: Params = { ...filters, app: app ? undefined : filters.app };
  const [result, mine] = await Promise.all([getLog(period, { ...filters, before }), getApps()]);
  const writable = mine.filter(({ rights }) => rights.write).map(({ id }) => id);

  return (
    <>
      <Toolbar
        path={path}
        period={period}
        keep={keep}
        // Les pages suivantes ne bougent pas pendant qu'on les lit.
        refresh={!before}
        range={result.ok ? { ...result.data.period, timezone: result.data.timezone } : undefined}
      />
      <Panel
        title="Journal des envois"
        description="Le contenu des messages n'est pas affiché, car il peut contenir un code ou un lien personnel."
      >
        <LogFilterForm path={path} period={period} filters={filters} keep={keep} apps={apps} />

        {result.ok && filters.app && filters.state === 'failed' && writable.includes(filters.app) && (
          <ResendAll
            app={filters.app}
            filter={{
              ...period,
              event: filters.event,
              channel: filters.channel,
              search: filters.search,
            }}
            any={result.data.rows.length > 0}
          />
        )}
        {!result.ok ? (
          <p className="form-error">{result.error}</p>
        ) : result.data.rows.length === 0 ? (
          <p>Aucun envoi ne correspond sur la période.</p>
        ) : (
          <SendTable
            sends={result.data.rows}
            timezone={result.data.timezone}
            label="Journal des envois"
            withApp={!app}
            writable={writable}
          />
        )}
        {result.ok && (
          <LogPages path={path} keep={keep} period={period} before={before} next={result.data.next} />
        )}
      </Panel>
    </>
  );
}
