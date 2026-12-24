'use client';

import { useState, useTransition } from 'react';
import { FormError } from '@/components/form';
import { removeUser } from '@/lib/account-actions';

export function RemoveUser({ email }: { email: string }) {
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function remove() {
    if (!confirm(`Retirer l'accès de ${email} ?`)) return;
    startTransition(async () => setError((await removeUser(email)).error));
  }

  return (
    <>
      <button type="button" className="danger" disabled={pending} onClick={remove}>
        Retirer l&apos;accès
      </button>
      <FormError>{error}</FormError>
    </>
  );
}
