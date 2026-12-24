'use client';

import { useActionState } from 'react';
import { FormError, SenderFields } from '@/components/form';
import { updateSender } from '@/lib/app-actions';

interface Props {
  app: string;
  name: string;
  email: string;
}

export function SenderForm({ app, name, email }: Props) {
  const [state, action, pending] = useActionState(updateSender.bind(null, app), {});
  return (
    <form action={action} className="form">
      <SenderFields
        name={state.input?.senderName ?? name}
        email={state.input?.senderEmail ?? email}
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
