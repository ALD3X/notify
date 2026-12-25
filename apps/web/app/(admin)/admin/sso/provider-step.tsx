'use client';

import { AppWindow, Globe, KeyRound } from 'lucide-react';
import { Choice } from '@/components/assistant-choice';
import { Step } from '@/components/assistant-step';
import type { ProviderId } from '@/lib/sso-providers';

const PROVIDERS = [
  {
    id: 'microsoft',
    icon: AppWindow,
    name: 'Microsoft',
    description: 'Les comptes Microsoft 365 de votre entreprise, dans Entra ID.',
  },
  {
    id: 'google',
    icon: Globe,
    name: 'Google',
    description: 'Les comptes Google Workspace de votre entreprise.',
  },
  {
    id: 'other',
    icon: KeyRound,
    name: 'Un autre fournisseur',
    description: 'Okta, Auth0, Keycloak, ou tout autre qui suit OpenID Connect.',
  },
] as const;

interface Props {
  provider: ProviderId;
  onChange: (provider: ProviderId) => void;
  onNext: () => void;
}

export function ProviderStep({ provider, onChange, onNext }: Props) {
  return (
    <Step
      title={'Quel compte utilisent vos collègues\u00a0?'}
      intro="La double authentification de l'entreprise s'appliquera aussi au dashboard."
      onSubmit={onNext}
    >
      <div className="choices" role="radiogroup" aria-label="Fournisseur">
        {PROVIDERS.map(({ id, ...choice }) => (
          <Choice
            key={id}
            group="provider"
            {...choice}
            checked={provider === id}
            onChange={() => onChange(id)}
          />
        ))}
      </div>
    </Step>
  );
}
