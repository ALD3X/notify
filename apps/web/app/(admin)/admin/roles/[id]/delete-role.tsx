'use client';

import { useState, useTransition } from 'react';
import { FormError } from '@/components/form';
import { deleteRole } from '@/lib/account-actions';

export function DeleteRole({ id, name }: { id: string; name: string }) {
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function remove() {
    if (!confirm(`Supprimer le rôle « ${name} » ?`)) return;
    startTransition(async () => setError((await deleteRole(id)).error));
  }

  return (
    <>
      <button type="button" className="danger" disabled={pending} onClick={remove}>
        Supprimer ce rôle
      </button>
      <FormError>{error}</FormError>
    </>
  );
}
