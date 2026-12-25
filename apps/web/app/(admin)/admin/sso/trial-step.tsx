'use client';

import { CircleCheck } from 'lucide-react';
import { useState, useTransition } from 'react';
import { Step } from '@/components/assistant-step';
import { FormError } from '@/components/form';
import { startTrial } from '@/lib/sso-actions';
import { type Outcome, OUTCOMES } from '@/lib/sso-providers';
import type { Sso } from '@/lib/types';

interface Props {
  sso: Sso;
  name: string;
  email: string;
  outcome: Outcome | null;
  onBack: () => void;
  onNext: () => void;
}

export function TrialStep({ sso, name, email, outcome, onBack, onNext }: Props) {
  const [failure, setFailure] = useState<string>();
  const [pending, startTransition] = useTransition();
  const works = sso.live !== null && !sso.draft;
  const { linked } = sso.me;
  const problem = failure ?? (outcome && OUTCOMES[outcome]);

  function leave() {
    startTransition(async () => {
      const res = await startTrial(); // ne revient qu'en cas d'échec : la page change
      if (res && !res.ok) setFailure(res.error);
    });
  }

  return (
    <Step
      title={works ? 'La connexion marche' : 'Connectez-vous pour essayer'}
      intro={
        works
          ? undefined
          : `Vous allez chez ${name}, puis vous revenez ici. Si tout va bien, la page de connexion proposera aussitôt ce compte à tous.`
      }
      onBack={onBack}
      onSubmit={works ? onNext : leave}
      pending={pending}
      submit={pending ? 'Ouverture…' : works ? 'Continuer' : `Se connecter avec ${name}`}
      aside={
        works && (
          <button type="button" className="quiet" disabled={pending} onClick={leave}>
            {linked ? 'Essayer de nouveau' : 'Relier mon compte'}
          </button>
        )
      }
    >
      {!pending && problem && <FormError>{problem}</FormError>}
      {works ? (
        <div className="linked" role="status">
          <CircleCheck aria-hidden />
          <div>
            <strong>La page de connexion propose {name}</strong>
            <p>
              {linked
                ? `Votre accès, ${email}, est relié à votre compte ${name}.`
                : outcome === 'other_account'
                  ? `Vous avez essayé avec un autre compte que le vôtre. Le vôtre, ${email}, se reliera la première fois que vous entrerez avec.`
                  : `Votre accès, ${email}, n'est pas encore relié à un compte ${name}.`}
            </p>
            <p>Chaque personne invitée entre avec le compte qui porte l&apos;adresse de son accès.</p>
          </div>
        </div>
      ) : (
        <p>
          Si {name} affiche une erreur au lieu de vous ramener ici, l&apos;adresse de retour
          n&apos;est sans doute pas déclarée : elle doit être exactement celle de l&apos;étape
          précédente.
        </p>
      )}
    </Step>
  );
}
