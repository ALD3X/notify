'use client';

import type { ReactNode } from 'react';
import { ExternalButton } from '@/components/assistant-step';
import { ENTRA_URL } from '@/lib/microsoft';
import type { ProviderId } from '@/lib/sso-providers';

/** Ce qui change d'un fournisseur à l'autre, dans les mots qu'il emploie. */
export const GUIDES: Record<ProviderId, Guide> = {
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
