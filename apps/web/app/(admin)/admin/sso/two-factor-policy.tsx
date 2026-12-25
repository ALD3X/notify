'use client';

import { useState, useTransition } from 'react';
import { FormError, keepValues } from '@/components/form';
import { saveTwoFactorPolicy } from '@/lib/two-factor-actions';
import type { TwoFactorPolicy } from '@/lib/types';

const POLICIES: { id: TwoFactorPolicy; name: string; detail: string }[] = [
  { id: 'admins', name: 'Les administrateurs', detail: 'Recommandé. Les autres peuvent la choisir.' },
  {
    id: 'everyone',
    name: 'Tout le monde',
    detail: 'À la prochaine page, chacun devra relier son téléphone.',
  },
  { id: 'optional', name: 'Personne', detail: 'Chacun choisit, depuis son compte.' },
];

export function TwoFactorPolicyForm({ policy }: { policy: TwoFactorPolicy }) {
  const [chosen, setChosen] = useState(policy);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  const save = () =>
    startTransition(async () => {
      const res = await saveTwoFactorPolicy(chosen);
      setError(res.ok ? undefined : res.error);
      setSaved(res.ok);
    });

  return (
    <form action={save} onReset={keepValues} className="form wide">
      <fieldset className="picks">
        <legend>Qui doit l&apos;activer</legend>
        {POLICIES.map(({ id, name, detail }) => (
          <label key={id} className="pick">
            <input
              type="radio"
              name="policy"
              checked={chosen === id}
              onChange={() => setChosen(id)}
            />
            <span>
              <strong>{name}</strong>
              <small>{detail}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <FormError>{error}</FormError>
      <div className="submit">
        <button type="submit" disabled={pending || chosen === policy}>
          Enregistrer
        </button>
        <span role="status">{saved && chosen === policy && !pending && 'Enregistré.'}</span>
      </div>
    </form>
  );
}
