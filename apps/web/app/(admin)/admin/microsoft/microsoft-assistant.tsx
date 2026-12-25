'use client';

import { Assistant, useAssistant } from '@/components/assistant';
import { plural } from '@/lib/format';
import { formatDay } from '@/lib/microsoft';
import type { Microsoft } from '@/lib/types';
import { AppsStep } from './apps-step';
import { MailboxesStep } from './mailboxes-step';
import { RegistrationStep } from './registration-step';
import { TestStep } from './test-step';

type StepId = 'registration' | 'mailboxes' | 'test' | 'apps';

/** Où en est la configuration. L'API fait foi : rien n'est retenu ici. */
function progress({ link, apps }: Microsoft) {
  // Rien ne dit quelles boîtes sont ouvertes dans Exchange, sinon un email qui part.
  const tested = Boolean(link?.testedAt);
  const ready = apps.filter(({ senders }) => senders.length > 0).length;
  return [
    {
      id: 'registration',
      label: 'Inscription',
      done: link !== null,
      detail: link ? `Jusqu'au ${formatDay(link.expiresOn)}` : undefined,
    },
    {
      id: 'mailboxes',
      label: 'Boîtes ouvertes',
      done: tested,
      detail: link?.everywhere ? 'Toutes' : tested ? 'Certaines' : undefined,
    },
    { id: 'test', label: 'Essai', done: tested, detail: undefined },
    {
      id: 'apps',
      label: 'Vos apps',
      done: ready > 0,
      detail: ready ? plural(ready, 'app prête', 'apps prêtes') : undefined,
    },
  ] as const;
}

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
