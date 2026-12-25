'use client';

import { useState, useTransition } from 'react';
import { Todo } from '@/components/assistant-choice';
import { Step } from '@/components/assistant-step';
import { CopyBlock } from '@/components/copy-block';
import { Field } from '@/components/form';
import { saveSso } from '@/lib/sso-actions';
import { issuerOf, type ProviderId, tenantOf } from '@/lib/sso-providers';
import type { SsoLink } from '@/lib/types';
import { GUIDES } from './guides';

const GUID = '00000000-0000-0000-0000-000000000000';
const RAW = { autoComplete: 'off', autoCapitalize: 'none', spellCheck: false } as const;

interface Props {
  provider: ProviderId;
  /** Ce qui est déjà déposé pour ce fournisseur. */
  link: SsoLink | null;
  callback: string;
  onBack: () => void;
  /** changed : il y a de nouveaux réglages. */
  onNext: (changed: boolean) => void;
}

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

  const field = (name: keyof typeof input) => ({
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
          <Field
            label={guide.client}
            placeholder={provider === 'microsoft' ? GUID : undefined}
            {...RAW}
            {...field('clientId')}
            required
          />
          {provider === 'microsoft' && (
            <Field
              label="ID de l'annuaire (locataire)"
              placeholder={GUID}
              {...RAW}
              {...field('address')}
              required
            />
          )}
          {provider === 'other' && (
            <>
              <Field
                label="Adresse du fournisseur (issuer)"
                placeholder="https://connexion.entreprise.fr"
                type="url"
                {...RAW}
                {...field('address')}
                required
              />
              <Field
                label="Son nom, sur le bouton de connexion"
                placeholder="Okta"
                maxLength={40}
                {...field('name')}
                required
              />
            </>
          )}
        </Todo>
        <Todo title="Copiez son secret client">
          <p>{guide.secret}</p>
          <Field
            label="Valeur du secret"
            hint={
              known
                ? 'Laissez vide pour garder le secret actuel.'
                : 'Il sera chiffré. Plus personne ne pourra le relire.'
            }
            type="password"
            {...RAW}
            {...field('secret')}
            required={!known}
          />
          {provider !== 'google' && (
            <Field
              label="Date d'expiration"
              hint={
                provider === 'microsoft'
                  ? 'Affichée à côté de la valeur. Une alerte vous préviendra 30 jours avant.'
                  : 'Laissez vide si ce secret n’expire pas. Sinon, une alerte vous préviendra 30 jours avant.'
              }
              type="date"
              {...field('expiresOn')}
              required={provider === 'microsoft'}
            />
          )}
        </Todo>
      </ol>
    </Step>
  );
}
