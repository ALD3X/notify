import { Check, Field } from '@/components/form';
import type { Draft } from '@/components/message-draft';
import { delay } from '@/lib/alert-rules';

const DELAYS = [5, 10, 15, 30, 60, 120, 240, 1440];

interface Props {
  form: Draft;
  onChange: (part: Partial<Draft>) => void;
}

/** Réunir les messages qui se suivent de près. La cloche, elle, montre chacun. */
export function GroupFields({ form, onChange }: Props) {
  if (!form.emailOn && !form.pushOn) return null;
  return (
    <>
      <Check
        id="grouped"
        label="Regrouper ceux qui se suivent"
        hint="Pour des commentaires ou des mentions : la personne reçoit un seul message au lieu de plusieurs."
        checked={form.grouped}
        onChange={(e) => onChange({ grouped: e.target.checked })}
      />
      {form.grouped && (
        <>
          <div className="field">
            <label htmlFor="groupMinutes">Attendre les suivants pendant</label>
            <select
              id="groupMinutes"
              value={form.group.minutes}
              onChange={(e) =>
                onChange({ group: { ...form.group, minutes: Number(e.target.value) } })
              }
            >
              {[...new Set([...DELAYS, form.group.minutes])]
                .sort((a, b) => a - b)
                .map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {delay(minutes)}
                  </option>
                ))}
            </select>
          </div>
          <Field
            id="groupTitle"
            label="Titre du message regroupé"
            hint="{{nombre}} est compté pour vous. La liste des messages réunis s'affiche dessous. S'il n'y en a qu'un, il part tel quel."
            placeholder="{{nombre}} nouveaux commentaires"
            maxLength={100}
            value={form.group.title}
            onChange={(e) => onChange({ group: { ...form.group, title: e.target.value } })}
            autoComplete="off"
            required
          />
        </>
      )}
    </>
  );
}
