'use client';

import { FormError, SenderFields } from '@/components/form';
import { updateSender } from '@/lib/app-actions';
import { useFormAction } from '@/lib/use-form-action';

interface Props {
  app: string;
  name: string;
  email: string;
}

export function SenderForm({ app, name, email }: Props) {
  const [state, action, pending] = useFormAction((form) => updateSender(app, form), {});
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
