'use client';

import { Check, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { findApp, platformName } from '@/lib/push';
import type { AppDetails } from '@/lib/types';
import { AppStep } from './app-step';
import { ConsoleStep } from './console-step';
import { DevicesStep } from './devices-step';
import { ProjectStep } from './project-step';

type StepId = 'project' | 'devices' | 'console' | 'app';

/** Ce que l'app a déjà, étape par étape. L'API fait foi : rien n'est retenu ici. */
function progress({ firebase }: AppDetails) {
  const web = findApp(firebase, 'web');
  const registered = firebase !== null && firebase.apps.length > 0;
  const steps = [
    { id: 'project', label: 'Projet Firebase', done: firebase !== null, detail: firebase?.project },
    {
      id: 'devices',
      label: 'Appareils',
      done: registered,
      detail: firebase?.apps.map((app) => platformName[app.platform]).join(', '),
    },
    {
      id: 'console',
      label: 'Réglages Google',
      done: registered && (!web || firebase.webPushKey !== null),
      detail: web && firebase?.webPushKey ? 'Clé Web Push ajoutée' : undefined,
    },
    { id: 'app', label: 'Votre app', done: false, detail: undefined },
  ] as const;
  // Android seul n'a rien à régler dans la console de Google.
  const needsConsole = !registered || web || findApp(firebase, 'ios');
  return steps.filter(({ id }) => id !== 'console' || needsConsole);
}

export function PushAssistant({ app }: { app: AppDetails }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<StepId | null>(null); // null : l'assistant est fermé

  if (!app.firebase && !app.canSaveFirebaseKey) {
    return (
      <p>
        Pour configurer les push ici, ajoutez d&apos;abord la variable{' '}
        <code>ENCRYPTION_KEY</code> à l&apos;API, comme expliqué dans le README.
      </p>
    );
  }

  const steps = progress(app);
  const todo = steps.find(({ done }) => !done)!.id;
  let action: string | undefined;
  if (!app.firebase) action = 'Configurer les push';
  else if (todo !== 'app') action = 'Terminer la configuration';
  else if (findApp(app.firebase, 'web')) action = "Envoyer un push d'essai";

  function open(at: StepId) {
    dialog.current?.showModal();
    setStep(at); // après l'ouverture : l'étape prend alors le focus
  }
  const close = () => dialog.current?.close();

  return (
    <>
      <div className="submit">
        {action && (
          <button type="button" onClick={() => open(todo)}>
            {action}
          </button>
        )}
        {app.firebase && (
          <button type="button" className="secondary" onClick={() => open('project')}>
            Modifier
          </button>
        )}
      </div>

      <dialog
        ref={dialog}
        className="assistant"
        aria-labelledby="assistant-title"
        onClose={() => setStep(null)}
      >
        {step && (
          <>
            <div className="rail">
              <h2 id="assistant-title">Configurer les push</h2>
              <p>{app.id}</p>
              <ol>
                {steps.map(({ id, label, detail, done }, i) => (
                  <li key={id}>
                    <button
                      type="button"
                      aria-current={id === step ? 'step' : undefined}
                      data-done={done || undefined}
                      // Les réglages Google peuvent attendre, pas ce qui précède.
                      disabled={steps.slice(0, i).some((s) => !s.done && s.id !== 'console')}
                      onClick={() => setStep(id)}
                    >
                      <span className="marker" aria-hidden>
                        {done ? <Check /> : i + 1}
                      </span>
                      <span>
                        {label}
                        {detail && <small>{detail}</small>}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
            {step === 'project' && (
              <ProjectStep app={app} onNext={() => setStep('devices')} />
            )}
            {step === 'devices' && (
              <DevicesStep
                app={app}
                onBack={() => setStep('project')}
                onNext={({ web, ios }) =>
                  setStep(ios || (web && !app.firebase?.webPushKey) ? 'console' : 'app')
                }
              />
            )}
            {step === 'console' && (
              <ConsoleStep
                app={app}
                onBack={() => setStep('devices')}
                onNext={() => setStep('app')}
              />
            )}
            {step === 'app' && (
              <AppStep
                app={app}
                onBack={() => setStep(steps.at(-2)!.id)}
                onNext={close}
              />
            )}
            <button type="button" className="quiet close" aria-label="Fermer" onClick={close}>
              <X aria-hidden />
            </button>
          </>
        )}
      </dialog>
    </>
  );
}
