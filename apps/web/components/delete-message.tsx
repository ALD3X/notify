'use client';

import { useState, useTransition } from 'react';
import { FormError } from '@/components/form';
import { deleteMessage } from '@/lib/message-actions';

export function DeleteMessage({ app, event }: { app: string; event: string }) {
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function remove() {
    const question = `Supprimer le message ${event} ? L'app ne pourra plus l'envoyer. Ses versions restent : recréez-le sous le même nom pour les retrouver.`;
    if (!confirm(question)) return;
    startTransition(async () => setError((await deleteMessage(app, event)).error));
  }

  return (
    <>
      <button type="button" className="danger" disabled={pending} onClick={remove}>
        Supprimer ce message
      </button>
      <FormError>{error}</FormError>
    </>
  );
}
