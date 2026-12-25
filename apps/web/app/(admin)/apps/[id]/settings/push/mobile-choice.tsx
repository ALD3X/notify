import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Choice } from '@/components/assistant-choice';
import { Field } from '@/components/form';

interface Props {
  id: 'android' | 'ios';
  icon: LucideIcon;
  name: string;
  /** Comment le magasin nomme cette app. */
  label: string;
  hint: ReactNode;
  /** undefined : la case n'est pas cochée. */
  value: string | undefined;
  /** Ce qui était enregistré, repris si on recoche. */
  saved: string | undefined;
  onChange: (value: string | undefined) => void;
}

export function MobileChoice({ id, icon, name, label, hint, value, saved, onChange }: Props) {
  return (
    <Choice
      icon={icon}
      name={name}
      checked={value !== undefined}
      onChange={(checked) => onChange(checked ? (saved ?? '') : undefined)}
    >
      <Field
        id={id}
        label={label}
        hint={hint}
        placeholder="fr.entreprise.app"
        value={value}
        onChange={(e) => onChange(e.target.value.trim())}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        required
      />
    </Choice>
  );
}
