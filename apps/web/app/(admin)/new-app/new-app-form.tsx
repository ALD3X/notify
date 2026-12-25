'use client';

import { Link } from '@/components/link';
import { useActionState } from 'react';
import { Field, FormError } from '@/components/form';
import { SenderFields } from '@/components/sender-fields';
import { NewKey } from '@/components/new-key';
import { Panel } from '@/components/page';
import { createApp } from '@/lib/app-actions';

export function NewAppForm({ notifyUrl }: { notifyUrl: string }) {
  const [state, action, pending] = useActionState(createApp, {});

  if (state.key) {
    return (
      <Panel title={`L'app ${state.app} est créée`}>
        <NewKey value={state.key} notifyUrl={notifyUrl} />
        <p className="actions">
          <Link href={`/apps/${state.app}/new-message`} className="button">
            Écrire son premier message
          </Link>{' '}
          <Link href={`/apps/${state.app}/settings`} className="button secondary">
            Configurer ses push
          </Link>
        </p>
      </Panel>
    );
  }

  return (
    <Panel title="L'app">
      <form action={action} className="form">
        <Field
          id="id"
          label="Identifiant"
          hint="Minuscules, chiffres et tirets. Il ne pourra plus changer."
          placeholder="ma-boutique"
          pattern="[a-z0-9][a-z0-9_\-]*"
          maxLength={40}
          defaultValue={state.input?.id}
          autoComplete="off"
          required
          autoFocus
        />
        <SenderFields name={state.input?.senderName} email={state.input?.senderEmail} />
        <FormError>{state.error}</FormError>
        <button type="submit" disabled={pending}>
          {pending ? 'Création en cours' : "Créer l'app"}
        </button>
      </form>
    </Panel>
  );
}
