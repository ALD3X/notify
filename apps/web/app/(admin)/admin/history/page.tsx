import Form from 'next/form';
import { Field } from '@/components/form';
import { Select } from '@/components/select';
import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import { Table } from '@/components/table';
import { getApps, getHistory, getSession } from '@/lib/api';
import { formatDateTime } from '@/lib/format-date';
import { actionName } from '@/lib/history';
import { withQuery } from '@/lib/period';

const PATH = '/admin/history';

export default async function HistoryPage({ searchParams }: PageProps<'/admin/history'>) {
  const params = await searchParams;
  const text = (name: string) => {
    const value = params[name];
    return typeof value === 'string' && value ? value.trim() : undefined;
  };
  const filters = { email: text('email'), app: text('app') };
  const before = text('before');
  const [{ rows, next }, apps, { timezone }] = await Promise.all([
    getHistory({ ...filters, before }),
    getApps(),
    getSession(),
  ]);
  const filtered = Object.values(filters).some(Boolean);

  return (
    <Panel title="Historique" description="Qui a changé quoi depuis ce dashboard.">
      <Form key={JSON.stringify(filters)} action={PATH} prefetch={false} className="filters">
        <Field id="email" label="Email" defaultValue={filters.email} autoComplete="off" />
        <Select
          id="app"
          label="App"
          options={apps.map(({ id }) => [id, id])}
          value={filters.app}
          any="Toutes"
        />
        <button type="submit">Filtrer</button>
        {filtered && <Link href={PATH}>Effacer les filtres</Link>}
      </Form>
      {rows.length === 0 ? (
        <p>{filtered ? 'Rien ne correspond.' : "Rien n'a encore été changé."}</p>
      ) : (
        <Table label="Historique" className="rows">
          <thead>
            <tr>
              <th>Date</th>
              <th>Personne</th>
              <th>Action</th>
              <th>App</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((entry) => (
              <tr key={entry.id}>
                <td className="nowrap">{formatDateTime(entry.at, timezone)}</td>
                <td>{entry.email}</td>
                <td data-main>
                  {actionName[entry.action] ?? entry.action}
                  {entry.target && <> : {entry.target}</>}
                  {entry.detail && <small>{entry.detail}</small>}
                </td>
                <td>{entry.app}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {(before || next) && (
        <nav className="pages" aria-label="Pages de l'historique">
          {before && <Link href={withQuery(PATH, filters)}>Les plus récents</Link>}
          {next && <Link href={withQuery(PATH, { ...filters, before: next })}>Les 50 suivants</Link>}
        </nav>
      )}
    </Panel>
  );
}
