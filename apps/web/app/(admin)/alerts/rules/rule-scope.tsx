import { LEVELS } from '@/lib/alerts';
import type { AlertRuleInput } from '@/lib/types';
import { Group, Pick } from './choices';
import { RuleBox } from './rule-box';

interface Props {
  draft: AlertRuleInput;
  onChange: (part: Partial<AlertRuleInput>) => void;
  apps: string[];
}

/** De quoi prévenir : à partir de quel niveau, et sur quelles apps. */
export function RuleScope({ draft, onChange, apps }: Props) {
  return (
    <>
      <Group title="À partir de quel niveau ?">
        {LEVELS.map(({ id, name, meaning }) => (
          <Pick
            key={id}
            type="radio"
            group="level"
            checked={draft.level === id}
            onChange={() => onChange({ level: id })}
            name={name}
            note={meaning}
          />
        ))}
      </Group>

      <Group title="Sur quoi ?">
        <Pick
          type="radio"
          group="scope"
          checked={draft.everywhere}
          onChange={() => onChange({ everywhere: true })}
          name="Toutes les apps et le service"
          note="Y compris les prochaines apps."
        />
        <Pick
          type="radio"
          group="scope"
          checked={!draft.everywhere}
          onChange={() => onChange({ everywhere: false })}
          name="Seulement ce que je choisis"
        />
        {!draft.everywhere && (
          <div className="sub-picks">
            {apps.map((app) => (
              <RuleBox key={app} {...{ draft, onChange }} list="apps" id={app} name={app} />
            ))}
            <Pick
              type="checkbox"
              checked={draft.service}
              onChange={(service) => onChange({ service })}
              name="Le service lui-même"
              note="La clé SendGrid, Redis, une file arrêtée."
            />
          </div>
        )}
      </Group>
    </>
  );
}
