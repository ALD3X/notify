'use client';

import { type ReactNode, useState, useTransition } from 'react';
import { ExternalButton, Step, Todo } from '@/components/assistant';
import { CopyBlock } from '@/components/copy-block';
import { Field } from '@/components/form';
import { ENTRA_URL } from '@/lib/microsoft';
import { saveSso } from '@/lib/sso-actions';
import { issuerOf, type ProviderId, tenantOf } from '@/lib/sso-providers';
import type { SsoLink } from '@/lib/types';

const GUID = '00000000-0000-0000-0000-000000000000';
const RAW = { autoComplete: 'off', autoCapitalize: 'none', spellCheck: false } as const;

/** Ce qui change d'un fournisseur à l'autre, dans les mots qu'il emploie. */
const GUIDES: Record<ProviderId, Guide> = {
  microsoft: {
    title: 'Inscrivez le dashboard chez Microsoft',
    declare: (
      <p>
        Dans Entra ID, Inscriptions d&apos;applications, puis Nouvelle inscription. Appelez-la
        Dashboard des notifications, et n&apos;acceptez que les comptes de votre annuaire.
      </p>
    ),
    open: <ExternalButton href={ENTRA_URL}>Ouvrir Microsoft Entra</ExternalButton>,
    callback: 'Dans Authentification, ajoutez une adresse de redirection de type Web :',
    client: "ID d'application (client)",
    secret: 'Dans Certificats et secrets, créez un secret client. Copiez tout de suite sa valeur : Microsoft ne la montre qu’une fois.',
  },
  google: {
    title: 'Déclarez le dashboard chez Google',
    declare: (
      <p>
        Créez un client de type Application Web. Dans Audience, choisissez Interne : seuls les
        comptes de votre entreprise pourront entrer.
      </p>
    ),
    open: (
      <ExternalButton href="https://console.cloud.google.com/auth/clients">
        Ouvrir Google Cloud
      </ExternalButton>
    ),
    callback: 'Ajoutez cette adresse aux URI de redirection autorisés :',
    client: 'ID client',
    secret: 'Google le montre à la création du client, à côté de son identifiant.',
  },
  other: {
    title: 'Déclarez le dashboard chez votre fournisseur',
    declare: <p>Créez une application web OpenID Connect, avec un secret client.</p>,
    callback: 'Donnez-lui cette adresse de retour :',
    client: 'Identifiant du client (client ID)',
    secret: 'Le fournisseur le donne avec l’identifiant du client.',
  },
};

interface Guide {
  title: string;
  declare: ReactNode;
  open?: ReactNode;
  callback: string;
  client: string;
  secret: string;
}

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
