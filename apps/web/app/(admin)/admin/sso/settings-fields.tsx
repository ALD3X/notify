import { Field } from '@/components/form';
import type { ProviderId } from '@/lib/sso-providers';
import { GUIDES } from './guides';

const GUID = '00000000-0000-0000-0000-000000000000';
const RAW = { autoComplete: 'off', autoCapitalize: 'none', spellCheck: false } as const;

export type SettingName = 'address' | 'clientId' | 'secret' | 'name' | 'expiresOn';
export interface FieldLink {
  id: string;
  value: string;
  onChange: (e: { target: { value: string } }) => void;
}

interface Props {
  provider: ProviderId;
  /** Relie un champ à sa valeur. */
  field: (name: SettingName) => FieldLink;
}

export function IdentifierFields({ provider, field }: Props) {
  return (
    <>
      <Field
        label={GUIDES[provider].client}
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
    </>
  );
}
