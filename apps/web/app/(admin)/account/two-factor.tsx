'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { CodeField } from '@/components/code-field';
import { FormError } from '@/components/form';
import { RecoveryCodes } from '@/components/recovery-codes';
import { TwoFactorSetup } from '@/components/two-factor-setup';
import { plural } from '@/lib/format';
import { removeTwoFactor, renewCodes } from '@/lib/two-factor-actions';
import type { Session } from '@/lib/types';

export function TwoFactor({ on, codesLeft, required }: Session['twoFactor']) {
  const router = useRouter();
  const [doing, setDoing] = useState<'phone' | 'codes' | 'remove'>();
  const [codes, setCodes] = useState<string[]>();
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function close() {
    setDoing(undefined);
    setCodes(undefined);
    setError(undefined);
    router.refresh();
  }
  const submit = (form: FormData) =>
    startTransition(async () => {
      const code = String(form.get('code'));
      if (doing === 'codes') {
        const res = await renewCodes(code);
        if (res.ok) setCodes(res.data.codes);
        return setError(res.ok ? undefined : res.error);
      }
      const res = await removeTwoFactor(code);
      if (res.ok) close();
      else setError(res.error);
    });

  if (codes) return <RecoveryCodes codes={codes} onDone={close} />;
  if (doing === 'phone') {
    return <TwoFactorSetup askPassword start="Continuer" onDone={close} onCancel={close} />;
  }
  if (doing) {
    return (
      <form action={submit} className="form">
        <CodeField hint="De votre téléphone, ou un code de secours." autoFocus />
        <FormError>{error}</FormError>
        <div className="submit">
          <button
            type="submit"
            className={doing === 'remove' ? 'danger' : undefined}
            disabled={pending}
          >
            {doing === 'remove' ? 'Retirer' : 'Créer de nouveaux codes'}
          </button>
          <button type="button" className="quiet" onClick={close}>
            Annuler
          </button>
        </div>
      </form>
    );
  }
  if (!on) {
    return (
      <button type="button" onClick={() => setDoing('phone')}>
        Activer
      </button>
    );
  }
  return (
    <>
      <p>
        <span className="badge success">Active</span>{' '}
        <span className={codesLeft < 3 ? 'badge warning' : undefined}>
          {plural(codesLeft, 'code de secours restant', 'codes de secours restants')}
        </span>
      </p>
      <div className="submit">
        <button type="button" className="secondary" onClick={() => setDoing('phone')}>
          Changer de téléphone
        </button>
        <button type="button" className="secondary" onClick={() => setDoing('codes')}>
          Créer de nouveaux codes
        </button>
        {!required && (
          <button type="button" className="quiet" onClick={() => setDoing('remove')}>
            Retirer
          </button>
        )}
      </div>
    </>
  );
}
