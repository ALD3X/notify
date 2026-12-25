'use client';

import { Assistant } from '@/components/assistant';
import { useAssistant } from '@/components/use-assistant';
import { findApp } from '@/lib/push';
import type { AppDetails } from '@/lib/types';
import { AppStep } from './app-step';
import { ConsoleStep } from './console-step';
import { DevicesStep } from './devices-step';
import { progress, type StepId } from './progress';
import { ProjectStep } from './project-step';

export function PushAssistant({ app }: { app: AppDetails }) {
  const assistant = useAssistant<StepId>();
  const { step, setStep, open, close } = assistant;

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

      <Assistant
        title="Configurer les push"
        subject={app.id}
        steps={steps.map((info, i) => ({
          ...info,
          // Les réglages Google peuvent attendre, pas ce qui précède.
          locked: steps.slice(0, i).some((s) => !s.done && s.id !== 'console'),
        }))}
        assistant={assistant}
      >
        {step === 'project' && <ProjectStep app={app} onNext={() => setStep('devices')} />}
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
          <ConsoleStep app={app} onBack={() => setStep('devices')} onNext={() => setStep('app')} />
        )}
        {step === 'app' && (
          <AppStep app={app} onBack={() => setStep(steps.at(-2)!.id)} onNext={close} />
        )}
      </Assistant>
    </>
  );
}
