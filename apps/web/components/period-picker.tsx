import { CalendarRange } from 'lucide-react';
import Form from 'next/form';
import { Link } from '@/components/link';
import { PageProgress } from '@/components/page-progress';
import { isPreset, type Params, type Period, PRESETS, withQuery } from '@/lib/period';

interface Props {
  path: string;
  period: Period;
  /** Autres filtres de la page, à garder quand la période change. */
  keep?: Params;
}

export function PeriodPicker({ path, period, keep = {} }: Props) {
  const custom = 'from' in period ? period : null;
  return (
    <div className="period">
      <nav className="switch" aria-label="Période">
        {PRESETS.map(({ value, label }) => (
          <Link
            key={value}
            href={withQuery(path, { ...keep, period: value })}
            aria-current={isPreset(period, value) ? 'true' : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      {/* La clé referme le panneau quand la période change. */}
      <details key={withQuery('', { ...period })} className="custom-period">
        <summary data-active={custom ? true : undefined}>
          <CalendarRange aria-hidden />
          Autre période
        </summary>
        <Form action={path} prefetch={false}>
          {Object.entries(keep).map(
            ([name, value]) =>
              value && <input key={name} type="hidden" name={name} value={value} />,
          )}
          <div className="field">
            <label htmlFor="from">Du</label>
            <input id="from" name="from" type="date" defaultValue={custom?.from} required />
          </div>
          <div className="field">
            <label htmlFor="to">Au</label>
            <input id="to" name="to" type="date" defaultValue={custom?.to} required />
          </div>
          <button type="submit">Afficher</button>
          <PageProgress />
        </Form>
      </details>
    </div>
  );
}
