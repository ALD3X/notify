import { Table } from '@/components/table';
import type { Comparison } from '@/lib/types';

const states = {
  new: { label: 'Nouveau', badge: 'badge success' },
  changed: { label: 'Modifié', badge: 'badge warning' },
  same: { label: 'Identique', badge: 'badge' },
};

interface Props {
  loaded: Comparison;
  events: string[];
  style: boolean;
  onEvents: (events: string[]) => void;
  onStyle: (style: boolean) => void;
}

/** Ce que l'import changerait ici, à cocher ligne par ligne. */
export function Differences({ loaded, events, style, onEvents, onStyle }: Props) {
  const toggle = (event: string, on: boolean) =>
    onEvents(on ? [...events, event] : events.filter((e) => e !== event));

  return (
    <Table label="Différences">
      <thead>
        <tr>
          <th>À importer</th>
          <th>Par rapport à ici</th>
          <th>Ce qui change</th>
        </tr>
      </thead>
      <tbody>
        {loaded.messages.map(({ event, state, changes }) => (
          <tr key={event}>
            <td>
              <label className="check">
                <input
                  type="checkbox"
                  checked={events.includes(event)}
                  disabled={state === 'same'}
                  onChange={(e) => toggle(event, e.target.checked)}
                />
                {event}
              </label>
            </td>
            <td>
              <span className={states[state].badge}>{states[state].label}</span>
            </td>
            <td>{changes.join(', ')}</td>
          </tr>
        ))}
        <tr>
          <td>
            <label className="check">
              <input
                type="checkbox"
                checked={style}
                disabled={!loaded.style}
                onChange={(e) => onStyle(e.target.checked)}
              />
              Habillage des emails
            </label>
          </td>
          <td>
            <span className={states[loaded.style ? 'changed' : 'same'].badge}>
              {states[loaded.style ? 'changed' : 'same'].label}
            </span>
          </td>
          <td>{loaded.style && 'logo, couleur ou pied de page'}</td>
        </tr>
      </tbody>
    </Table>
  );
}
