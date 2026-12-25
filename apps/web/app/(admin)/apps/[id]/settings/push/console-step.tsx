'use client';

import { useState, useTransition } from 'react';
import { Todo } from '@/components/assistant-choice';
import { ExternalButton, Step } from '@/components/assistant-step';
import { Field } from '@/components/form';
import { cloudMessagingUrl, findApp } from '@/lib/push';
import { saveWebPushKey } from '@/lib/push-actions';
import { AppleKey } from './apple-key';
import type { StepProps } from './step';

/** Les deux réglages que Google et Apple réservent à leur site. */
export function ConsoleStep({ app, onBack, onNext }: StepProps) {
  const firebase = app.firebase!;
  const web = findApp(firebase, 'web');
  const ios = findApp(firebase, 'ios');
  const [key, setKey] = useState(firebase.webPushKey ?? '');
  const [error, setError] = useState<{ error: string }>();
  const [pending, startTransition] = useTransition();
  const messaging = (
    <ExternalButton href={cloudMessagingUrl(firebase.project)}>Ouvrir Firebase</ExternalButton>
  );

  function submit() {
    if (!web || key === firebase.webPushKey) return onNext();
    startTransition(async () => {
      const res = await saveWebPushKey(app.id, key);
      if (res.ok) onNext();
      else setError(res);
    });
  }

  return (
    <Step
      title={web && ios ? 'Deux réglages à faire à la main' : 'Un réglage à faire à la main'}
      intro={
        ios
          ? "Google et Apple ne les proposent que sur leur site."
          : 'Google ne le propose que sur son site.'
      }
      onBack={onBack}
      onSubmit={submit}
      pending={pending}
      error={pending ? undefined : error}
      aside={
        web &&
        !firebase.webPushKey && (
          <button type="button" className="quiet" onClick={onNext}>
            Plus tard
          </button>
        )
      }
    >
      {web && (
        <section>
          <h4>Clé Web Push, pour le navigateur</h4>
          <ol className="todo">
            <Todo title="Ouvrez les réglages Cloud Messaging" action={messaging} />
            <Todo title="Cliquez sur «&nbsp;Générer une paire de clés&nbsp;»">
              <p>Tout en bas, sous «&nbsp;Certificats Web Push&nbsp;».</p>
            </Todo>
            <Todo title="Copiez la clé affichée et collez-la ici">
              <Field
                id="webPushKey"
                label="Clé publique"
                placeholder="BNc3…"
                value={key}
                onChange={(e) => setKey(e.target.value.trim())}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                required
              />
            </Todo>
          </ol>
        </section>
      )}
      {ios && <AppleKey bundle={ios.identifier} messaging={messaging} />}
    </Step>
  );
}
