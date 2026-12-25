'use client';

import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface TodoProps {
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}

/** Une chose à faire, dans une liste numérotée. */
export function Todo({ title, children, action }: TodoProps) {
  return (
    <li>
      <div>
        <strong>{title}</strong>
        {children}
      </div>
      {action}
    </li>
  );
}

interface ChoiceProps {
  icon: LucideIcon;
  name: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Le nom du groupe, si un seul choix est possible. */
  group?: string;
  /** Ce qu'il faut préciser une fois ce choix fait. */
  children?: ReactNode;
}

export function Choice(props: ChoiceProps) {
  const { icon: Icon, name, description, checked, onChange, group, children } = props;
  return (
    <div className="choice" data-checked={checked || undefined}>
      <label>
        <input
          type={group ? 'radio' : 'checkbox'}
          name={group}
          checked={checked}
          onChange={(e) => onChange(e.currentTarget.checked)}
        />
        <Icon aria-hidden />
        <span>
          <strong>{name}</strong>
          {description && <small>{description}</small>}
        </span>
      </label>
      {checked && children}
    </div>
  );
}
