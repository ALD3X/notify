'use client';

import { useState, useTransition } from 'react';
import { Todo } from '@/components/assistant-choice';
import { ExternalButton, Step } from '@/components/assistant-step';
import { Field } from '@/components/form';
import { ENTRA_URL } from '@/lib/microsoft';
import { saveRegistration } from '@/lib/microsoft-actions';
import type { MicrosoftLink, RegistrationInput } from '@/lib/types';

const GUID = '00000000-0000-0000-0000-000000000000';
const RAW = { autoComplete: 'off', autoCapitalize: 'none', spellCheck: false } as const;

interface Props {
  link: MicrosoftLink | null;
  onNext: () => void;
}

export function RegistrationStep({ link, onNext }: Props) {
  const saved: RegistrationInput = {
    tenant: link?.tenant ?? '',
    clientId: link?.clientId ?? '',
    secret: '',
    expiresOn: link?.expiresOn ?? '',
  };
  const [input, setInput] = useState(saved);
  const [error, setError] = useState<{ error: string }>();
  const [pending, startTransition] = useTransition();
  const known = link?.clientId === input.clientId && link.tenant === input.tenant;

  const field = (name: keyof RegistrationInput) => ({
    id: name,
    value: input[name],
    onChange: (e: { target: { value: string } }) =>
      setInput({ ...input, [name]: e.target.value.trim() }),
  });

  function submit() {
    const same = known && !input.secret && input.expiresOn === saved.expiresOn;
    if (same) return onNext();
    startTransition(async () => {
      const res = await saveRegistration(input);
      if (res.ok) onNext();
      else setError(res);
    });
  }

  return (
    <Step
      title={link ? "L'inscription du service" : 'Inscrivez le service chez Microsoft'}
      intro={
        link
          ? 'Un secret client finit toujours par expirer. Créez-en un autre, puis collez-le ici : les envois ne s’arrêtent pas.'
          : "Le service a sa propre identité dans votre annuaire : personne n'a de compte à relier, ni de mot de passe à donner."
      }
      onSubmit={submit}
      pending={pending}
      submit={pending ? 'Vérification…' : undefined}
      error={pending ? undefined : error}
    >
      <ol className="todo">
        <Todo
          title={link ? "Ouvrez l'inscription" : "Créez l'inscription"}
          action={<ExternalButton href={ENTRA_URL}>Ouvrir Microsoft Entra</ExternalButton>}
        >
          <p>
            {link
              ? "Dans Entra ID, puis Inscriptions d'applications."
              : "Dans Entra ID, Inscriptions d'applications, puis Nouvelle inscription. Appelez-la Notifications, et gardez les choix proposés."}
          </p>
        </Todo>
        <Todo title="Copiez ses deux identifiants">
          <p>Ils s&apos;affichent sur la page de l&apos;inscription.</p>
          <Field
            label="ID d'application (client)"
            placeholder={GUID}
            {...RAW}
            {...field('clientId')}
            required
          />
          <Field
            label="ID de l'annuaire (locataire)"
            placeholder={GUID}
            {...RAW}
            {...field('tenant')}
            required
          />
        </Todo>
        <Todo title={link ? 'Créez un nouveau secret client' : 'Créez un secret client'}>
          <p>
            Dans Certificats et secrets. Copiez tout de suite sa <strong>Valeur</strong> :
            Microsoft ne la montre qu&apos;une fois.
          </p>
          <Field
            label="Valeur du secret"
            hint={known ? 'Laissez vide pour garder le secret actuel.' : 'Il sera chiffré. Plus personne ne pourra le relire.'}
            type="password"
            {...RAW}
            {...field('secret')}
            required={!known}
          />
          <Field
            label="Date d'expiration"
            hint="Affichée à côté de la valeur. Le dashboard vous préviendra 30 jours avant."
            type="date"
            {...field('expiresOn')}
            required
          />
        </Todo>
      </ol>
    </Step>
  );
}
