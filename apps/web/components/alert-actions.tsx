'use client';

import { useState, useTransition } from 'react';
import { FormError } from '@/components/form';
import { changeAlert } from '@/lib/alert-actions';
import type { Alert } from '@/lib/types';

interface Props {
  alert: Alert;
  /** Dans une liste, les boutons restent discrets. */
  quiet?: boolean;
}

/** Prendre en charge arrête les relances. Résoudre ferme l'alerte. */
export function AlertActions({ alert, quiet }: Props) {
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  if (alert.resolvedAt || !alert.canChange) return null;

  const act = (action: 'acknowledge' | 'resolve') =>
    startTransition(async () => setError((await changeAlert(alert.id, action)).error));

  return (
    <div className="actions-row">
      {!alert.acknowledgedAt && alert.level !== 'log' && (
        <button
          type="button"
          className={quiet ? 'secondary' : undefined}
          disabled={pending}
          aria-label={`Prendre en charge : ${alert.title}`}
          onClick={() => act('acknowledge')}
        >
          Prendre en charge
        </button>
      )}
      <button
        type="button"
        className={quiet ? 'quiet' : 'secondary'}
        disabled={pending}
        aria-label={`Résoudre : ${alert.title}`}
        onClick={() => act('resolve')}
      >
        Résoudre
      </button>
      <FormError>{error}</FormError>
    </div>
  );
}
