'use client';

import { useState, useTransition } from 'react';
import { FormError } from '@/components/form';
import { setPaused } from '@/lib/sending-actions';

export function PauseButton({ app }: { app: string }) {
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  return (
    <div>
      <button
        type="button"
        className="danger"
        disabled={pending}
        onClick={() => startTransition(async () => setError((await setPaused(app, true)).error))}
      >
        Suspendre les envois
      </button>
      <FormError>{error}</FormError>
    </div>
  );
}
