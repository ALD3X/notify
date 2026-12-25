import { Field } from '@/components/form';
import type { ProviderId } from '@/lib/sso-providers';
import { GUIDES } from './guides';
import type { FieldLink, SettingName } from './settings-fields';

const RAW = { autoComplete: 'off', autoCapitalize: 'none', spellCheck: false } as const;

interface Props {
  provider: ProviderId;
  /** Relie un champ à sa valeur. */
  field: (name: SettingName) => FieldLink;
  /** Un secret est déjà déposé pour cette déclaration. */
  known: boolean;
}

export function SecretFields({ provider, field, known }: Props) {
  return (
    <>
      <p>{GUIDES[provider].secret}</p>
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
    </>
  );
}
