'use client';

import type { ReactNode } from 'react';

export function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <fieldset className="picks">
      <legend>{title}</legend>
      {note && <p className="hint">{note}</p>}
      {children}
    </fieldset>
  );
}

interface PickProps {
  type: 'checkbox' | 'radio';
  /** Réunit les choix qui s'excluent. */
  group?: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  name: string;
  note?: string;
}

export function Pick({ type, group, checked, onChange, name, note }: PickProps) {
  return (
    <label className="pick">
      <input
        type={type}
        name={group}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        <strong>{name}</strong>
        {note && <small>{note}</small>}
      </span>
    </label>
  );
}

interface ChoiceProps {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  options: [number, string][];
}

export function Choice({ id, label, value, onChange, options }: ChoiceProps) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {options.map(([option, name]) => (
          <option key={option} value={option}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
}
