import Form from 'next/form';
import { Link } from '@/components/link';
import { Field } from '@/components/form';
import { Select } from '@/components/select';
import { Panel } from '@/components/page';
import { PageProgress } from '@/components/page-progress';
import { ResendAll } from '@/components/resend';
import { SendTable } from '@/components/send-table';
import { Toolbar } from '@/components/toolbar';
import { getApps } from '@/lib/api';
import { getLog, type LogFilters } from '@/lib/api-log';
import { channelName } from '@/lib/format';
import { type Params, readPeriod, withQuery } from '@/lib/period';

const STATES = [
  ['sent', 'Envoyés'],
  ['grouped', 'Regroupés'],
  ['rejected', 'Rejetés'],
  ['failed', 'Échecs'],
  ['skipped', 'Non envoyés'],
  ['refused', 'Refusés par la personne'],
  ['queued', 'En attente'],
  ['canceled', 'Annulés'],
];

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
  const filtered = Object.values(keep).some(Boolean);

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
        {/* La clé remet les champs à jour quand on arrive par un lien déjà filtré. */}
        <Form
          key={JSON.stringify(keep)}
          action={path}
          prefetch={false}
          className="filters"
        >
          {Object.entries(period).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <Field
            id="search"
            label="Utilisateur ou email"
            defaultValue={filters.search}
            autoComplete="off"
          />
          {apps && (
            <Select
              id="app"
              label="App"
              options={apps.map((id) => [id, id])}
              value={filters.app}
              any="Toutes"
            />
          )}
          <Field
            id="event"
            label="Événement"
            defaultValue={filters.event}
            autoComplete="off"
          />
          <Select id="channel" label="Canal" options={Object.entries(channelName)} value={filters.channel} />
          <Select id="state" label="État" options={STATES} value={filters.state} />
          <button type="submit">Filtrer</button>
          <PageProgress />
          {filtered && <Link href={withQuery(path, { ...period })}>Effacer les filtres</Link>}
        </Form>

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
        {result.ok && (before || result.data.next) && (
          <nav className="pages" aria-label="Pages du journal">
            {before && (
              <Link href={withQuery(path, { ...keep, ...period })}>Les plus récents</Link>
            )}
            {result.data.next && (
              <Link
                href={withQuery(path, { ...keep, ...period, before: result.data.next })}
              >
                Les 50 suivants
              </Link>
            )}
          </nav>
        )}
      </Panel>
    </>
  );
}
