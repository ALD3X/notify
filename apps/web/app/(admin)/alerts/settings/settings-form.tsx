'use client';

import { useActionState, useState, useTransition } from 'react';
import { Field, FormError } from '@/components/form';
import { saveSettings, sendTestEmail } from '@/lib/alert-actions';
import type { AlertSettings } from '@/lib/types';

interface Props {
  settings: AlertSettings;
  /** L'adresse actuelle du dashboard. */
  address: string;
  /** À qui part l'essai. */
  email: string;
}

export function SettingsForm({ settings, address, email }: Props) {
  const [state, action, pending] = useActionState(saveSettings, {});
  const [test, setTest] = useState<{ error?: string; saved?: boolean }>({});
  const [testing, startTest] = useTransition();
  const input = { ...settings, ...state.input };

  return (
    <>
      <form action={action} className="form">
        <Field
          id="senderName"
          label="Nom de l'expéditeur"
          placeholder="Alertes notifications"
          defaultValue={input.senderName}
          maxLength={80}
        />
        <Field
          id="senderEmail"
          label="Adresse de l'expéditeur"
          hint="Son domaine doit être authentifié dans SendGrid."
          type="email"
          placeholder="alertes@dvgroup.fr"
          defaultValue={input.senderEmail}
        />
        <Field
          id="dashboardUrl"
          label="Adresse du dashboard"
          hint="Les alertes contiennent un lien vers lui."
          type="url"
          defaultValue={input.dashboardUrl || address}
        />
        <FormError>{state.error}</FormError>
        <div className="submit">
          <button type="submit" disabled={pending}>
            Enregistrer
          </button>
          <span role="status">{state.saved && !pending && 'Enregistré.'}</span>
        </div>
      </form>
      {settings.senderEmail && (
        <div className="try">
          <button
            type="button"
            className="secondary"
            disabled={testing}
            onClick={() => startTest(async () => setTest(await sendTestEmail()))}
          >
            {testing ? 'Envoi en cours' : "M'envoyer un essai"}
          </button>
          <span role="status">{test.saved && !testing && `Parti vers ${email}.`}</span>
          <FormError>{test.error}</FormError>
        </div>
      )}
    </>
  );
}
