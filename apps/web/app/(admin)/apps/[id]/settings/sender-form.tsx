'use client';

import { Mail, Send } from 'lucide-react';
import { useState } from 'react';
import { Choice } from '@/components/assistant-choice';
import { FormError, keepValues } from '@/components/form';
import { SenderFields } from '@/components/sender-fields';
import { updateSender } from '@/lib/sender-actions';
import type { AppDetails, Provider } from '@/lib/types';
import { useFormAction } from '@/lib/use-form-action';

type Props = Pick<AppDetails, 'id' | 'senderName' | 'senderEmail' | 'provider' | 'microsoft'>;

export function SenderForm({ id, senderName, senderEmail, provider: saved, microsoft }: Props) {
  const [provider, setProvider] = useState<Provider>(saved);
  const [state, action, pending] = useFormAction((form) => updateSender(id, provider, form), {});
  return (
    <form action={action} onReset={keepValues} className="form">
      {(microsoft || saved === 'microsoft') && (
        <fieldset className="choices">
          <legend>Ses emails partent</legend>
          <Choice
            group="provider"
            icon={Send}
            name="Par SendGrid"
            description="Autant d'emails qu'il en faut, avec le suivi : livrés, ouverts, rejetés."
            checked={provider === 'sendgrid'}
            onChange={() => setProvider('sendgrid')}
          />
          <Choice
            group="provider"
            icon={Mail}
            name="Depuis une boîte Microsoft 365"
            description="Ils restent dans ses éléments envoyés. 30 par minute au plus, sans suivi."
            checked={provider === 'microsoft'}
            onChange={() => setProvider('microsoft')}
          />
        </fieldset>
      )}
      <SenderFields
        name={state.input?.senderName ?? senderName}
        email={state.input?.senderEmail ?? senderEmail}
        provider={provider}
      />
      <FormError>{state.error}</FormError>
      <div className="submit">
        <button type="submit" disabled={pending}>
          Enregistrer
        </button>
        <span role="status">{state.saved && !pending && 'Enregistré.'}</span>
      </div>
    </form>
  );
}
