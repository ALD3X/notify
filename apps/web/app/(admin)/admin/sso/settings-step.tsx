'use client';

import { useState, useTransition } from 'react';
import { Todo } from '@/components/assistant-choice';
import { Step } from '@/components/assistant-step';
import { CopyBlock } from '@/components/copy-block';
import { saveSso } from '@/lib/sso-actions';
import { issuerOf, type ProviderId, tenantOf } from '@/lib/sso-providers';
import type { SsoLink } from '@/lib/types';
import { GUIDES } from './guides';
import { SecretFields } from './secret-fields';
import { type FieldLink, IdentifierFields, type SettingName } from './settings-fields';

interface Props {
  provider: ProviderId;
  /** Ce qui est déjà déposé pour ce fournisseur. */
  link: SsoLink | null;
  callback: string;
  onBack: () => void;
  /** changed : il y a de nouveaux réglages. */
  onNext: (changed: boolean) => void;
}

/** Ce qu'un administrateur recopie de chez le fournisseur. */
export function SettingsStep({ provider, link, callback, onBack, onNext }: Props) {
  const guide = GUIDES[provider];
  const [input, setInput] = useState({
    address: provider === 'microsoft' ? tenantOf(link?.issuer ?? '') : (link?.issuer ?? ''),
    clientId: link?.clientId ?? '',
    secret: '',
    name: link?.name ?? '',
    expiresOn: link?.expiresOn ?? '',
  });
  const [error, setError] = useState<{ error: string }>();
  const [pending, startTransition] = useTransition();
  const issuer = issuerOf(provider, input.address);
  const known = link?.issuer === issuer && link.clientId === input.clientId;

  const field = (name: SettingName): FieldLink => ({
    id: name,
    value: input[name],
    onChange: (e: { target: { value: string } }) =>
      setInput({ ...input, [name]: name === 'name' ? e.target.value : e.target.value.trim() }),
  });

  function submit() {
    const { clientId, secret, name, expiresOn } = input;
    const same =
      known &&
      !secret &&
      expiresOn === (link.expiresOn ?? '') &&
      (provider !== 'other' || name === link.name);
    if (same) return onNext(false);
    startTransition(async () => {
      const res = await saveSso({
        issuer,
        clientId,
        secret: secret || undefined,
        name: provider === 'other' ? name : undefined,
        expiresOn: expiresOn || undefined,
      });
      if (res.ok) onNext(true);
      else setError(res);
    });
  }

  return (
    <Step
      title={guide.title}
      intro="Le service vérifie ces réglages avant de les garder. La page de connexion ne change qu'après un essai réussi."
      onBack={onBack}
      onSubmit={submit}
      pending={pending}
      submit={pending ? 'Vérification…' : undefined}
      error={pending ? undefined : error}
    >
      <ol className="todo">
        <Todo title={link ? 'Ouvrez sa déclaration' : 'Déclarez le dashboard'} action={guide.open}>
          {guide.declare}
        </Todo>
        <Todo title="Donnez-lui l'adresse de retour">
          <p>{guide.callback}</p>
          <CopyBlock label="Adresse de retour" text={callback} />
        </Todo>
        <Todo title={provider === 'microsoft' ? 'Copiez ses deux identifiants' : 'Copiez son identifiant'}>
          <IdentifierFields provider={provider} field={field} />
        </Todo>
        <Todo title="Copiez son secret client">
          <SecretFields provider={provider} field={field} known={known} />
        </Todo>
      </ol>
    </Step>
  );
}
