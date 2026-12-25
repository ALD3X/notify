'use client';

import { CircleCheck } from 'lucide-react';
import { useState, useTransition } from 'react';
import { Step } from '@/components/assistant-step';
import { Field, FormError } from '@/components/form';
import { sendTestMail } from '@/lib/microsoft-actions';
import type { Microsoft } from '@/lib/types';

interface Props {
  microsoft: Microsoft;
  /** À qui part l'essai. */
  email: string;
  onBack: () => void;
  onNext: () => void;
}

export function TestStep({ microsoft, email, onBack, onNext }: Props) {
  const [first = ''] = microsoft.apps
    .flatMap(({ sender, senders }) => [sender ?? '', ...senders])
    .filter((address) => address && !address.startsWith('@'));
  const [from, setFrom] = useState(first);
  /** L'adresse d'où est parti le dernier essai réussi. */
  const [sent, setSent] = useState<string>();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const done = sent === from;

  function submit() {
    if (done) return onNext();
    startTransition(async () => {
      const res = await sendTestMail(from);
      setSent(res.ok ? from : undefined);
      setError(res.ok ? undefined : res.error);
    });
  }

  return (
    <Step
      title="Envoyez-vous un email"
      intro={`Un vrai email part de la boîte choisie vers ${email}.`}
      onBack={onBack}
      onSubmit={submit}
      pending={pending}
      submit={pending ? 'Envoi…' : done ? 'Continuer' : "Envoyer l'essai"}
      aside={
        !done && (
          <button type="button" className="quiet" onClick={onNext}>
            Plus tard
          </button>
        )
      }
    >
      <Field
        id="testFrom"
        label="Depuis"
        hint="Une des boîtes ouvertes à l'étape précédente."
        type="email"
        placeholder="support@entreprise.fr"
        value={from}
        onChange={(e) => setFrom(e.target.value.trim())}
        autoComplete="off"
        required
      />
      <div role="status">
        {done && !pending && (
          <div className="linked">
            <CircleCheck aria-hidden />
            <div>
              <strong>Microsoft a accepté l&apos;email</strong>
              <p>
                Vérifiez qu&apos;il arrive bien à {email}. Il est aussi dans les éléments envoyés de{' '}
                {sent}.
              </p>
            </div>
          </div>
        )}
      </div>
      {error && !done && !pending && (
        <div>
          <FormError>{error}</FormError>
          <p className="hint">
            Un droit donné dans Exchange ou dans Entra met de 30 minutes à 2 heures à
            s&apos;appliquer. Vous pouvez fermer cette fenêtre et réessayer plus tard.
          </p>
          <p className="hint">
            Si Microsoft ne trouve pas la boîte, donnez l&apos;adresse avec laquelle elle se connecte :
            elle diffère parfois de l&apos;email.
          </p>
        </div>
      )}
    </Step>
  );
}
