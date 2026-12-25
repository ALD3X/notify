import type { Provider } from '@/lib/types';
import { Field } from '@/components/form';

interface SenderProps {
  name?: string;
  email?: string;
  /** Ce qui envoie les emails de l'app. */
  provider?: Provider;
}

export function SenderFields({ name, email, provider = 'sendgrid' }: SenderProps) {
  const microsoft = provider === 'microsoft';
  return (
    <>
      <Field
        id="senderName"
        label="Nom de l'expéditeur"
        hint={
          microsoft
            ? 'Affiché en tête des emails. Les messageries montrent plutôt le nom que la boîte porte chez Microsoft.'
            : 'Affiché dans la boîte mail du destinataire.'
        }
        placeholder="Ma Boutique"
        defaultValue={name}
        maxLength={80}
      />
      <Field
        id="senderEmail"
        label="Adresse de l'expéditeur"
        hint={
          microsoft
            ? "Une boîte de l'entreprise, parmi les adresses Microsoft 365 ouvertes à cette app."
            : 'Son domaine doit être authentifié dans SendGrid, sinon les emails sont refusés.'
        }
        type="email"
        placeholder="no-reply@boutique.fr"
        defaultValue={email}
        required
      />
    </>
  );
}
