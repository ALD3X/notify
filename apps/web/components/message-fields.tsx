'use client';

import type { ReactNode } from 'react';
import type { Content, EmailInput, Format } from '@/lib/types';
import { Field, TextArea } from '@/components/form';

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

interface EmailFieldsProps {
  email: EmailInput;
  onChange: (email: EmailInput) => void;
}

export function EmailFields({ email, onChange }: EmailFieldsProps) {
  const simple = email.format === 'text';
  return (
    <>
      <Field
        id="emailTitle"
        label="Objet"
        placeholder="Commande {{numero}} expédiée"
        maxLength={200}
        value={email.title}
        onChange={(e) => onChange({ ...email, title: e.target.value })}
        required
      />
      <div className="field">
        <label htmlFor="emailFormat">Mise en forme</label>
        <select
          id="emailFormat"
          value={email.format}
          onChange={(e) => onChange({ ...email, format: e.target.value as Format })}
        >
          <option value="text">Texte simple, habillé aux couleurs de l&apos;app</option>
          <option value="html">HTML, envoyé tel quel</option>
        </select>
      </div>
      <TextArea
        id="emailBody"
        label={simple ? 'Contenu' : 'Contenu HTML'}
        hint={
          simple
            ? '**gras**, [un lien](https://boutique.fr), - pour une liste, # pour un titre.'
            : undefined
        }
        className={simple ? 'prose' : undefined}
        rows={9}
        spellCheck={simple}
        placeholder={simple ? 'Bonjour {{prenom}},' : '<p>Bonjour {{prenom}},</p>'}
        value={email.body}
        onChange={(e) => onChange({ ...email, body: e.target.value })}
        required
      />
      {simple && (
        <Field
          id="emailButton"
          label="Bouton (facultatif)"
          hint="Il ouvre la page indiquée plus bas."
          placeholder="Suivre mon colis"
          maxLength={60}
          value={email.button ?? ''}
          onChange={(e) => onChange({ ...email, button: e.target.value })}
          autoComplete="off"
        />
      )}
    </>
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
