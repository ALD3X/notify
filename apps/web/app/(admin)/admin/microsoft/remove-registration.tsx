'use client';

import { useState, useTransition } from 'react';
import { FormError } from '@/components/form';
import { removeRegistration } from '@/lib/microsoft-actions';

/** apps : celles dont tous les emails passent par Microsoft. */
export function RemoveRegistration({ apps }: { apps: string[] }) {
  const [asked, setAsked] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function remove() {
    startTransition(async () => {
      const res = await removeRegistration();
      if (!res.ok) setError(res.error);
    });
  }

  if (!asked) {
    return (
      <button type="button" className="danger" onClick={() => setAsked(true)}>
        Retirer
      </button>
    );
  }
  return (
    <div className="confirm">
      <p>
        {apps.length > 0
          ? `Tous les emails de ${apps.join(', ')} passent par Microsoft : ils échoueront.`
          : 'Les emails envoyés au nom d’une personne seront refusés.'}
      </p>
      <button type="button" className="danger" disabled={pending} onClick={remove}>
        Retirer Microsoft 365
      </button>
      <button type="button" className="secondary" onClick={() => setAsked(false)}>
        Annuler
      </button>
      <FormError>{error}</FormError>
    </div>
  );
}
