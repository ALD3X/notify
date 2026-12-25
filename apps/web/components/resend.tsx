'use client';

import { useState, useTransition } from 'react';
import { resend, type ResendFilter, sendNow } from '@/lib/sending-actions';
import { plural } from '@/lib/format';

/** Dit ce qui est reparti, ou pourquoi rien ne l'est. */
function outcome({ error, count }: { error?: string; count?: number }) {
  if (error) return error;
  if (count === undefined) return undefined;
  return count
    ? `${plural(count, 'message repart', 'messages repartent')}.`
    : 'Rien à renvoyer : ces messages sont périmés, effacés ou déjà repartis.';
}

function useResend(app: string, filter: ResendFilter) {
  const [result, setResult] = useState<{ error?: string; count?: number }>({});
  const [pending, startTransition] = useTransition();
  const run = () => startTransition(async () => setResult(await resend(app, filter)));
  return { run, pending, failed: Boolean(result.error), text: outcome(result) };
}

/** Sur la ligne d'un échec. */
export function ResendOne({ app, id }: { app: string; id: string }) {
  const { run, pending, text } = useResend(app, { id });
  return (
    <span className="resend">
      <button type="button" className="quiet" disabled={pending} onClick={run}>
        Renvoyer
      </button>
      <span aria-live="polite">{!pending && text}</span>
    </span>
  );
}

/** Sur la ligne d'un message prévu plus tard. */
export function SendNow({ app, id }: { app: string; id: string }) {
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  return (
    <span className="resend">
      <button
        type="button"
        className="quiet"
        disabled={pending}
        onClick={() => startTransition(async () => setError((await sendNow(app, id)).error))}
      >
        Envoyer maintenant
      </button>
      <span aria-live="polite">{error}</span>
    </span>
  );
}

interface ResendAllProps {
  app: string;
  filter: ResendFilter;
  /** Le journal montre des échecs. Une fois repartis, il n'en reste que le résultat. */
  any: boolean;
}

/** Au-dessus du journal d'une app, quand il ne montre que des échecs. */
export function ResendAll({ app, filter, any }: ResendAllProps) {
  const { run, pending, failed, text } = useResend(app, filter);

  function confirmAndRun() {
    const question =
      'Renvoyer tous les échecs que montrent ces filtres, y compris sur les pages suivantes ? Vérifiez que la cause est corrigée.';
    if (confirm(question)) run();
  }

  if (!any && !text) return null;
  return (
    <div className="resend-all">
      {any && (
        <button type="button" className="secondary" disabled={pending} onClick={confirmAndRun}>
          {pending ? 'Envoi en cours' : 'Renvoyer tous ces échecs'}
        </button>
      )}
      <span role={failed ? 'alert' : 'status'} className={failed ? 'form-error' : undefined}>
        {!pending && text}
      </span>
    </div>
  );
}
