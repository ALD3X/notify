'use client';

import { useActionState } from 'react';
import { Field, FormError } from '@/components/form';
import { saveLimit } from '@/lib/app-actions';

export function LimitForm({ app, limit }: { app: string; limit: number | null }) {
  const [state, action, pending] = useActionState(saveLimit.bind(null, app), {});
  return (
    <form action={action} className="form">
      <Field
        id="limit"
        label="Limite de sécurité, en messages par heure"
        hint="Emails et push réunis. Au-delà, les envois sont suspendus et une alerte critique part. Laissez vide pour ne pas limiter."
        type="number"
        inputMode="numeric"
        min={1}
        max={1_000_000}
        placeholder="Sans limite"
        defaultValue={state.input ?? limit ?? ''}
      />
      <FormError>{state.error}</FormError>
      <div className="submit">
        <button type="submit" disabled={pending}>
          Enregistrer
        </button>
        <span role="status">{state.saved && !pending && 'Enregistré.'}</span>
      </div>
    </form>
  );
}
