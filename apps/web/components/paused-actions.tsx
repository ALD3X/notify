'use client';

import { useState, useTransition } from 'react';
import { FormError } from '@/components/form';
import { discardWaiting, setPaused } from '@/lib/sending-actions';
import { plural } from '@/lib/format';

export function PausedActions({ app, waiting }: { app: string; waiting: number }) {
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const messages = plural(waiting, 'message', 'messages');

  function discard() {
    if (!confirm(`Abandonner ${messages} ? Ils ne partiront jamais.`)) return;
    startTransition(async () => setError((await discardWaiting(app)).error));
  }

  return (
    <div className="actions-row">
      <button
        type="button"
        disabled={pending}
        onClick={() => startTransition(async () => setError((await setPaused(app, false)).error))}
      >
        Reprendre les envois
      </button>
      {waiting > 0 && (
        <button type="button" className="danger" disabled={pending} onClick={discard}>
          Abandonner {messages}
        </button>
      )}
      <FormError>{error}</FormError>
    </div>
  );
}
