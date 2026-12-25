'use client';

import { useState, useTransition } from 'react';
import { Field, FormError } from '@/components/form';
import { NewKey } from '@/components/new-key';
import { createKey, revokeKey } from '@/lib/app-actions';
import type { Rights } from '@/lib/types';
import { useFormAction } from '@/lib/use-form-action';
import { AccessKey, type AccessKeyInfo } from './access-key';

interface Props {
  app: string;
  rights: Rights;
  notifyUrl: string;
  keys: AccessKeyInfo[];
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
          {keys.map((row) => (
            <AccessKey
              key={row.id}
              row={row}
              canRevoke={rights.delete}
              confirming={confirming === row.id}
              revoking={revoking}
              onAsk={setConfirming}
              onRevoke={revoke}
            />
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
