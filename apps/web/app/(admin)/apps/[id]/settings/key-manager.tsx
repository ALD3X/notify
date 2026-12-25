'use client';

import { useState, useTransition } from 'react';
import { Field, FormError } from '@/components/form';
import { NewKey } from '@/components/new-key';
import { createKey, revokeKey } from '@/lib/app-actions';
import type { Rights } from '@/lib/types';
import { useFormAction } from '@/lib/use-form-action';

interface KeyRow {
  id: string;
  name: string;
  hint: string;
  created: string;
  lastUsed: string | null;
}

interface Props {
  app: string;
  rights: Rights;
  notifyUrl: string;
  keys: KeyRow[];
}

export function KeyManager({ app, rights, notifyUrl, keys }: Props) {
  const [created, create, creating] = useFormAction((form) => createKey(app, form), {});
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [revoking, startRevoking] = useTransition();

  function revoke(id: string) {
    startRevoking(async () => {
      const result = await revokeKey(app, id);
      setError(result.error);
      if (!result.error) setConfirming(null);
    });
  }

  return (
    <>
      {keys.length === 0 ? (
        <p>Aucune clé : cette app ne peut rien envoyer.</p>
      ) : (
        <ul className="keys">
          {keys.map((key) => (
            <li key={key.id}>
              <div>
                <strong>{key.name}</strong>
                {key.hint && <code>{key.hint}…</code>}
                <p>
                  Créée le {key.created}.{' '}
                  {key.lastUsed ? `Dernier appel le ${key.lastUsed}.` : 'Jamais utilisée.'}
                </p>
              </div>
              {confirming === key.id ? (
                <div className="confirm">
                  <p>Les appels avec cette clé seront refusés tout de suite.</p>
                  <button
                    type="button"
                    className="danger"
                    disabled={revoking}
                    onClick={() => revoke(key.id)}
                  >
                    Révoquer la clé
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setConfirming(null)}
                  >
                    Annuler
                  </button>
                </div>
              ) : (
                rights.delete && (
                  <button
                    type="button"
                    className="secondary"
                    aria-label={`Révoquer la clé ${key.name}`}
                    onClick={() => setConfirming(key.id)}
                  >
                    Révoquer
                  </button>
                )
              )}
            </li>
          ))}
        </ul>
      )}
      <FormError>{error}</FormError>

      {created.key && <NewKey value={created.key} notifyUrl={notifyUrl} />}
      {rights.write && (
        <form action={create} className="form-inline">
          <Field
            id="name"
            label="Nouvelle clé"
            placeholder="Serveur de production"
            maxLength={60}
            autoComplete="off"
            required
          />
          <button type="submit" className="secondary" disabled={creating}>
            Créer une clé
          </button>
        </form>
      )}
      <FormError>{created.error}</FormError>
    </>
  );
}
