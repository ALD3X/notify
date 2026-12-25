'use client';

import { FormError, keepValues, TextArea } from '@/components/form';
import { saveSenders } from '@/lib/sender-actions';
import { useFormAction } from '@/lib/use-form-action';

/** Réservé aux administrateurs : écrire au nom d'une personne engage l'entreprise. */
export function SendersForm({ app, senders }: { app: string; senders: string[] }) {
  const [state, action, pending] = useFormAction((form) => saveSenders(app, form), {});
  return (
    <form action={action} onReset={keepValues} className="form">
      <TextArea
        id="senders"
        name="senders"
        label="Adresses, une par ligne"
        hint="Une adresse partagée, celle d'une personne, ou @entreprise.fr pour toutes celles d'un domaine."
        placeholder="support@entreprise.fr"
        rows={Math.max(3, senders.length + 1)}
        defaultValue={senders.join('\n')}
        autoCapitalize="none"
        spellCheck={false}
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
