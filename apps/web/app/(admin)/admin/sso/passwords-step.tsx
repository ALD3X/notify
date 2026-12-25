'use client';

import { KeyRound, ShieldCheck } from 'lucide-react';
import { useState, useTransition } from 'react';
import { Choice } from '@/components/assistant-choice';
import { Step } from '@/components/assistant-step';
import { requireSso } from '@/lib/sso-actions';
import type { SsoLink } from '@/lib/types';

interface Props {
  link: SsoLink;
  /** La personne connectée est déjà entrée avec ce compte. */
  linked: boolean;
  onBack: () => void;
  onDone: () => void;
}

export function PasswordsStep({ link, linked, onBack, onDone }: Props) {
  const { name } = link;
  const [required, setRequired] = useState(link.required);
  const [error, setError] = useState<{ error: string }>();
  const [pending, startTransition] = useTransition();
  const blocked = required && !link.required && !linked;

  function submit() {
    if (required === link.required) return onDone();
    startTransition(async () => {
      const res = await requireSso(required);
      if (res.ok) onDone();
      else setError(res);
    });
  }

  return (
    <Step
      title={'Gardez-vous les comptes locaux\u00a0?'}
      onBack={onBack}
      onSubmit={submit}
      pending={pending}
      disabled={blocked}
      submit={pending ? 'Enregistrement…' : 'Terminer'}
      error={pending ? undefined : error}
    >
      <div className="choices" role="radiogroup" aria-label="Façons d'entrer">
        <Choice
          group="required"
          icon={KeyRound}
          name={`${name} ou un compte local`}
          description={`La page de connexion laisse le choix. Si ${name} est en panne, vos administrateurs entrent encore avec leur mot de passe.`}
          checked={!required}
          onChange={() => setRequired(false)}
        />
        <Choice
          group="required"
          icon={ShieldCheck}
          name={`${name} seulement`}
          description="Plus aucun mot de passe n'ouvre le dashboard. Les sessions ouvertes le restent."
          checked={required}
          onChange={() => setRequired(true)}
        />
      </div>
      {blocked && (
        <div className="notice">
          <p>
            Reliez d&apos;abord votre propre compte, à l&apos;étape précédente : sinon, vous pourriez
            ne plus pouvoir entrer.
          </p>
        </div>
      )}
      {required && !blocked && (
        <p className="hint">
          Si {name} ne marche plus, la commande <code>allow-passwords</code> de l&apos;API accepte de
          nouveau les mots de passe.
        </p>
      )}
    </Step>
  );
}
