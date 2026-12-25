'use client';

import { useState, useTransition } from 'react';
import { FormError } from '@/components/form';
import { discardSso } from '@/lib/sso-actions';

export function DiscardDraft() {
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  return (
    <>
      <button
        type="button"
        className="secondary"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const res = await discardSso();
            setError(res.ok ? undefined : res.error);
          })
        }
      >
        Abandonner ces réglages
      </button>
      <FormError>{error}</FormError>
    </>
  );
}
