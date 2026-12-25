import type { AlertRuleInput } from '@/lib/types';
import { Pick } from './choices';

interface Props {
  draft: AlertRuleInput;
  onChange: (part: Partial<AlertRuleInput>) => void;
  list: 'apps' | 'roles' | 'users' | 'channels';
  id: string;
  name: string;
  note?: string;
}

/** Une case dans une liste : apps, rôles, personnes ou salons. */
export function RuleBox({ draft, onChange, list, id, name, note }: Props) {
  return (
    <Pick
      type="checkbox"
      checked={draft[list].includes(id)}
      onChange={(on) =>
        onChange({ [list]: on ? [...draft[list], id] : draft[list].filter((x) => x !== id) })
      }
      name={name}
      note={note}
    />
  );
}
