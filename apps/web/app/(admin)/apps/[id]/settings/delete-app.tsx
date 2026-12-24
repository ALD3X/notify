'use client';

import { useState, useTransition } from 'react';
import { Field, FormError } from '@/components/form';
import { deleteApp } from '@/lib/app-actions';

export function DeleteApp({ app }: { app: string }) {
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="form-inline"
      action={() =>
        startTransition(async () => {
          const result = await deleteApp(app);
          setError(result.error);
        })
      }
    >
      <Field
        id="confirmation"
        label={`Tapez ${app} pour confirmer`}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        autoComplete="off"
      />
      <button type="submit" className="danger" disabled={typed !== app || pending}>
        Supprimer l&apos;app
      </button>
      <FormError>{error}</FormError>
    </form>
  );
}
