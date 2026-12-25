'use client';

import type { ReactNode } from 'react';
import { Field } from '@/components/form';
import type { Content } from '@/lib/types';

interface ChannelProps {
  name: string;
  on: boolean;
  onToggle: (on: boolean) => void;
  children: ReactNode;
}

export function Channel({ name, on, onToggle, children }: ChannelProps) {
  return (
    <fieldset>
      <legend>
        <label className="check">
          <input type="checkbox" checked={on} onChange={(e) => onToggle(e.target.checked)} />
          {name}
        </label>
      </legend>
      {on && children}
    </fieldset>
  );
}

interface ShortFieldsProps {
  id: 'push' | 'inbox';
  content: Content;
  onChange: (content: Content) => void;
}

/** Un titre et une phrase, pour un push ou pour la cloche. */
export function ShortFields({ id, content, onChange }: ShortFieldsProps) {
  return (
    <>
      <Field
        id={`${id}Title`}
        label="Titre"
        placeholder="Colis expédié"
        maxLength={100}
        value={content.title}
        onChange={(e) => onChange({ ...content, title: e.target.value })}
        required
      />
      <Field
        id={`${id}Body`}
        label="Texte"
        placeholder="La commande {{numero}} est en route."
        maxLength={1000}
        value={content.body}
        onChange={(e) => onChange({ ...content, body: e.target.value })}
        required
      />
    </>
  );
}
