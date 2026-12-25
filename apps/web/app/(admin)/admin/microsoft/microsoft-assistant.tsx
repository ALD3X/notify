'use client';

import { Assistant } from '@/components/assistant';
import { useAssistant } from '@/components/use-assistant';
import type { Microsoft } from '@/lib/types';
import { AppsStep } from './apps-step';
import { MailboxesStep } from './mailboxes-step';
import { progress, type StepId } from './progress';
import { RegistrationStep } from './registration-step';
import { TestStep } from './test-step';

/** email : la personne connectée, à qui part l'essai. */
export function MicrosoftAssistant({ microsoft, email }: { microsoft: Microsoft; email: string }) {
  const assistant = useAssistant<StepId>();
  const { setStep, open, close } = assistant;
  const { link } = microsoft;
  // Sans inscription, les autres étapes n'ont rien à montrer.
  const step = link ? assistant.step : assistant.step && 'registration';

  return (
    <>
      <div className="submit">
        {!link?.testedAt && (
          <button type="button" onClick={() => open(link ? 'mailboxes' : 'registration')}>
            {link ? 'Terminer la configuration' : 'Relier Microsoft 365'}
          </button>
        )}
        {link?.testedAt && (
          <button type="button" onClick={() => open('test')}>
            Envoyer un essai
          </button>
        )}
        {link && (
          <button type="button" className="secondary" onClick={() => open('registration')}>
            Modifier
          </button>
        )}
      </div>

      <Assistant
        title="Relier Microsoft 365"
        subject="Pour toutes les apps"
        steps={progress(microsoft).map((info) => ({
          ...info,
          locked: !link && info.id !== 'registration',
        }))}
        assistant={{ ...assistant, step }}
      >
        {step === 'registration' && (
          <RegistrationStep link={link} onNext={() => setStep('mailboxes')} />
        )}
        {step === 'mailboxes' && (
          <MailboxesStep
            microsoft={microsoft}
            onBack={() => setStep('registration')}
            onNext={() => setStep('test')}
          />
        )}
        {step === 'test' && (
          <TestStep
            microsoft={microsoft}
            email={email}
            onBack={() => setStep('mailboxes')}
            onNext={() => setStep('apps')}
          />
        )}
        {step === 'apps' && (
          <AppsStep microsoft={microsoft} onBack={() => setStep('test')} onNext={close} />
        )}
      </Assistant>
    </>
  );
}
