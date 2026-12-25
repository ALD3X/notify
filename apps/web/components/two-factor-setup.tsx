'use client';

import { useState, useTransition } from 'react';
import { CodeField } from '@/components/code-field';
import { Field, FormError } from '@/components/form';
import { RecoveryCodes } from '@/components/recovery-codes';
import { confirmTwoFactor, type Enrollment, startTwoFactor } from '@/lib/two-factor-actions';

interface Props {
  /** Demander son mot de passe d'abord. Inutile juste après une connexion. */
  askPassword: boolean;
  start: string;
  onDone: () => void;
  onCancel?: () => void;
}

/** Relier un téléphone : scanner, donner un code, puis garder les codes de secours. */
export function TwoFactorSetup({ askPassword, start, onDone, onCancel }: Props) {
  const [enrollment, setEnrollment] = useState<Enrollment>();
  const [codes, setCodes] = useState<string[]>();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const begin = (form: FormData) =>
    startTransition(async () => {
      const res = await startTwoFactor(askPassword ? String(form.get('current')) : undefined);
      setError(res.ok ? undefined : res.error);
      if (res.ok) setEnrollment(res.data);
    });
  const confirm = (form: FormData) =>
    startTransition(async () => {
      const res = await confirmTwoFactor(String(form.get('code')));
      setError(res.ok ? undefined : res.error);
      if (res.ok) setCodes(res.data.codes);
    });
  const cancel = onCancel && (
    <button type="button" className="quiet" onClick={onCancel}>
      Annuler
    </button>
  );

  if (codes) return <RecoveryCodes codes={codes} onDone={onDone} />;
  if (!enrollment) {
    return (
      <form action={begin} className="form">
        {askPassword && (
          <Field
            id="current-password"
            name="current"
            label="Mot de passe actuel"
            type="password"
            autoComplete="current-password"
            required
          />
        )}
        <FormError>{error}</FormError>
        <div className="submit">
          <button type="submit" disabled={pending}>
            {start}
          </button>
          {cancel}
        </div>
      </form>
    );
  }
  return (
    <form action={confirm} className="form enroll">
      <ol className="todo">
        <li>
          <div>
            <strong>Scannez ce code avec votre application</strong>
            <p>Microsoft Authenticator, Google Authenticator, 1Password ou une autre.</p>
            <img src={enrollment.image} alt="QR code à scanner" width={184} height={184} />
            <details className="more">
              <summary>Je ne peux pas scanner</summary>
              <p>Saisissez cette clé dans l&apos;application :</p>
              <code>{enrollment.secret.match(/.{4}/g)!.join(' ')}</code>
            </details>
          </div>
        </li>
        <li>
          <div>
            <strong>Donnez le code qu&apos;elle affiche</strong>
            <CodeField label="Code à 6 chiffres" inputMode="numeric" />
            <FormError>{error}</FormError>
          </div>
        </li>
      </ol>
      <div className="submit">
        <button type="submit" disabled={pending}>
          Activer
        </button>
        {cancel}
      </div>
    </form>
  );
}
