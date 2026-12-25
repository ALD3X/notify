'use client';

import { useState, useTransition } from 'react';
import { Field, FormError } from '@/components/form';
import { sendTest } from '@/lib/message-actions';
import { channelName } from '@/lib/format';
import type { TestReport } from '@/lib/types';

interface Props {
  app: string;
  event: string;
  email: boolean;
  /** Un push ou la cloche : il faut dire à qui. */
  user: boolean;
  data: Record<string, string>;
  /** Le test envoie la version enregistrée, pas le brouillon. */
  dirty: boolean;
}

const statuses = {
  sent: { label: 'Envoyé', badge: 'badge success' },
  failed: { label: 'Échec', badge: 'badge error' },
  skipped: { label: 'Non envoyé', badge: 'badge' },
  grouped: { label: 'Regroupé', badge: 'badge' },
  refused: { label: 'Refusé', badge: 'badge' },
  queued: { label: 'Nouvel essai en attente', badge: 'badge warning' },
  canceled: { label: 'Annulé', badge: 'badge' },
};

export function MessageTest({ app, event, email, user, data, dirty }: Props) {
  const [report, setReport] = useState<TestReport>();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const [address, setAddress] = useState('');
  const [userId, setUserId] = useState('');

  function run() {
    startTransition(async () => {
      const result = await sendTest(app, event, {
        email: address || undefined,
        userId: userId || undefined,
        data,
      });
      setReport(result.ok ? result.data : undefined);
      setError(result.ok ? undefined : result.error);
    });
  }

  return (
    <>
      <form action={run} className="form-inline">
        {email && (
          <Field
            id="testEmail"
            label="Adresse email"
            type="email"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            required
          />
        )}
        {user && (
          <Field
            id="testUser"
            label="Utilisateur (userId), pour le push et la cloche"
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            autoComplete="off"
            required={!email}
          />
        )}
        <button type="submit" disabled={pending || dirty}>
          {pending ? 'Envoi en cours' : 'Envoyer un test'}
        </button>
      </form>
      {dirty && <p className="hint">Enregistrez vos modifications pour les tester.</p>}
      <FormError>{error}</FormError>
      <div role="status">
        {report && !pending && (
          <ul className="results">
            {report.results.map((r) => (
              <li key={r.channel}>
                {channelName[r.channel]}
                <span className={statuses[r.status].badge}>{statuses[r.status].label}</span>
                {r.error}
              </li>
            ))}
            {report.dryRun && (
              <li>Mode simulation (DRY_RUN) : rien n&apos;est vraiment parti.</li>
            )}
          </ul>
        )}
      </div>
    </>
  );
}
