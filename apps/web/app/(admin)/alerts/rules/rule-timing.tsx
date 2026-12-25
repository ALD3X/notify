import { Choice } from './choices';
import { delay } from '@/lib/alert-rules';
import type { AlertRuleInput } from '@/lib/types';

const DELAYS = [0, 15, 30, 60];
const REPEATS = [15, 30, 60, 240];

interface Props {
  draft: AlertRuleInput;
  onChange: (part: Partial<AlertRuleInput>) => void;
}

export function RuleTiming({ draft, onChange }: Props) {
  return (
    <div className="pair">
      <Choice
        id="after"
        label="Quand prévenir ?"
        value={draft.afterMinutes}
        onChange={(afterMinutes) => onChange({ afterMinutes })}
        options={DELAYS.map((minutes) => [
          minutes,
          minutes ? `Après ${delay(minutes)} sans prise en charge` : 'Tout de suite',
        ])}
      />
      <Choice
        id="repeat"
        label="Relancer ?"
        value={draft.repeatMinutes ?? 0}
        onChange={(minutes) => onChange({ repeatMinutes: minutes || null })}
        options={[
          [0, 'Non'],
          ...REPEATS.map((minutes): [number, string] => [
            minutes,
            `Toutes les ${minutes === 60 ? 'heures' : delay(minutes)}`,
          ]),
        ]}
      />
    </div>
  );
}
