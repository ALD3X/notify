'use client';

import { useActionState, useState } from 'react';
import { Check, Field, FormError, keepValues } from '@/components/form';
import { saveHours } from '@/lib/app-actions';
import type { Hours } from '@/lib/types';

const USUAL: Hours = { from: '08:00', to: '18:00' };

export function HoursForm({ app, hours }: { app: string; hours: Hours | null }) {
  const [state, action, pending] = useActionState(saveHours.bind(null, app), {});
  const [always, setAlways] = useState(!hours);
  const [{ from, to }, setHours] = useState(hours ?? USUAL);
  return (
    <form action={action} onReset={keepValues} className="form">
      <Check
        id="always"
        label="Envoyer à toute heure"
        checked={always}
        onChange={(e) => setAlways(e.target.checked)}
      />
      {!always && (
        <div className="field-pair">
          <Field
            id="from"
            label="De"
            type="time"
            value={from}
            onChange={(e) => setHours({ from: e.target.value, to })}
            required
          />
          <Field
            id="to"
            label="À"
            type="time"
            value={to}
            onChange={(e) => setHours({ from, to: e.target.value })}
            required
          />
        </div>
      )}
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
