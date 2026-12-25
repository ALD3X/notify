'use client';

import { useState, useTransition } from 'react';
import { FormError } from '@/components/form';
import { plural } from '@/lib/format';
import { removeSso } from '@/lib/sso-actions';

/** withoutPassword : le nombre de personnes qui n'entrent qu'avec ce compte. */
export function RemoveSso({ name, withoutPassword }: { name: string; withoutPassword: number }) {
  const [asked, setAsked] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function remove() {
    startTransition(async () => {
      const res = await removeSso();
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
        {withoutPassword > 0
          ? `${plural(withoutPassword, "personne n'a", "personnes n'ont")} pas de mot de passe : créez-leur ensuite un lien, chacun depuis sa page.`
          : 'Tout le monde a un mot de passe : personne ne perd son accès.'}
      </p>
      <button type="button" className="danger" disabled={pending} onClick={remove}>
        Retirer {name}
      </button>
      <button type="button" className="secondary" onClick={() => setAsked(false)}>
        Annuler
      </button>
      <FormError>{error}</FormError>
    </div>
  );
}
