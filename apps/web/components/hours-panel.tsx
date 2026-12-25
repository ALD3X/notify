import type { Stats } from '@/lib/types';
import { formatCount } from '@/lib/format';
import { Panel } from '@/components/page';
import { Table } from '@/components/table';

const WEEKDAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

/** Les envois par jour de la semaine et par heure, du plus clair au plus foncé. */
export function HoursPanel({ hours }: { hours: Stats['hours'] }) {
  if (!hours.length) return null;
  const counts = new Map(hours.map((h) => [`${h.weekday} ${h.hour}`, h.count]));
  const most = Math.max(...counts.values());

  return (
    <Panel
      title="Heures d'envoi"
      description="Total des envois sur la période, par jour de la semaine."
      aside={
        <p className="legend levels">
          Moins
          {[1, 2, 3, 4, 5].map((level) => (
            <i key={level} data-level={level} />
          ))}
          Plus
        </p>
      }
    >
      <Table label="Heures d'envoi" className="heatmap">
        <thead>
          <tr>
            <th>Jour</th>
            {HOURS.map((hour) => (
              <th key={hour}>{hour}&nbsp;h</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {WEEKDAYS.map((name, i) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              {HOURS.map((hour) => {
                const count = counts.get(`${i + 1} ${hour}`) ?? 0;
                return (
                  <td key={hour} data-level={Math.ceil((count / most) * 5)}>
                    {count > 0 && formatCount(count)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </Table>
    </Panel>
  );
}
