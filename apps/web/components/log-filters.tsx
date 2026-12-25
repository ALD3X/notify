import Form from 'next/form';
import { Field } from '@/components/form';
import { Link } from '@/components/link';
import { PageProgress } from '@/components/page-progress';
import { Select } from '@/components/select';
import type { LogFilters } from '@/lib/api-log';
import { channelName } from '@/lib/format';
import { type Params, type Period, withQuery } from '@/lib/period';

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
  period: Period;
  filters: LogFilters;
  /** Les filtres à garder dans l'adresse. */
  keep: Params;
  /** Apps à proposer. */
  apps?: string[];
}

export function LogFilterForm({ path, period, filters, keep, apps }: Props) {
  const filtered = Object.values(keep).some(Boolean);
  return (
    // La clé remet les champs à jour quand on arrive par un lien déjà filtré.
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
  );
}
