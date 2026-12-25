import { Todo } from '@/components/assistant-choice';
import { Field } from '@/components/form';

const RAW = { autoComplete: 'off', autoCapitalize: 'none', spellCheck: false } as const;

interface FieldLink {
  id: string;
  value: string;
  onChange: (e: { target: { value: string } }) => void;
}

interface Props {
  /** L'inscription existe déjà : ce secret remplace le précédent. */
  renew: boolean;
  /** Le secret actuel peut être gardé. */
  known: boolean;
  field: (name: 'secret' | 'expiresOn') => FieldLink;
}

export function SecretTodo({ renew, known, field }: Props) {
  return (
    <Todo title={renew ? 'Créez un nouveau secret client' : 'Créez un secret client'}>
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
  );
}
