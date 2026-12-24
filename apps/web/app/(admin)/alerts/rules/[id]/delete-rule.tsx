'use client';

import { useState, useTransition } from 'react';
import { FormError } from '@/components/form';
import { deleteRule } from '@/lib/alert-actions';

export function DeleteRule({ id, name }: { id: string; name: string }) {
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function remove() {
    if (!confirm(`Supprimer la règle « ${name} » ?`)) return;
    startTransition(async () => setError((await deleteRule(id)).error));
  }

  return (
    <div>
      <button type="button" className="danger" disabled={pending} onClick={remove}>
        Supprimer cette règle
      </button>
      <FormError>{error}</FormError>
    </div>
  );
}
