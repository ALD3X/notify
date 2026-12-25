'use client';

import { useEffect, useState } from 'react';
import { Assistant } from '@/components/assistant';
import { useAssistant } from '@/components/use-assistant';
import { formatDay } from '@/lib/microsoft';
import { type Outcome, type ProviderId, providerOf } from '@/lib/sso-providers';
import type { Sso } from '@/lib/types';
import { PasswordsStep } from './passwords-step';
import { ProviderStep } from './provider-step';
import { SettingsStep } from './settings-step';
import { TrialStep } from './trial-step';

type StepId = 'provider' | 'settings' | 'trial' | 'passwords';

interface Props {
  sso: Sso;
  /** La personne connectée. */
  email: string;
  /** L'adresse de retour à déclarer chez le fournisseur. */
  callback: string;
  /** Elle revient d'un essai. */
  outcome: Outcome | null;
}

export function SsoAssistant({ sso, email, callback, outcome }: Props) {
  const assistant = useAssistant<StepId>();
  const { step, setStep, open, close } = assistant;
  const { live, draft } = sso;
  const link = draft ?? live;
  const ready = live !== null && !draft;
  const [chosen, setChosen] = useState<ProviderId>();
  const provider = chosen ?? (link ? providerOf(link) : 'microsoft');
  const [result, setResult] = useState(outcome);

  // De retour du fournisseur, l'assistant reprend où il en était. Une fois lu, le résultat quitte
  // l'adresse : recharger la page ne doit pas le montrer encore.
  useEffect(() => {
    if (!outcome) return;
    open('trial');
    window.history.replaceState(null, '', '/admin/sso');
  }, []);

  return (
    <>
      <div className="submit">
        {!ready && (
          <button type="button" onClick={() => open(draft ? 'trial' : 'provider')}>
            {draft ? 'Terminer la configuration' : 'Configurer la connexion'}
          </button>
        )}
        {link && (
          <button type="button" className={ready ? undefined : 'secondary'} onClick={() => open('settings')}>
            Modifier
          </button>
        )}
        {ready && (
          <button type="button" className="secondary" onClick={() => open('passwords')}>
            Régler les mots de passe
          </button>
        )}
      </div>

      <Assistant
        title="Compte de l'entreprise"
        subject="Pour toutes les personnes invitées"
        steps={[
          {
            id: 'provider',
            label: 'Fournisseur',
            detail: link?.name,
            done: link !== null,
            locked: false,
          },
          {
            id: 'settings',
            label: 'Réglages',
            detail: link?.expiresOn ? `Jusqu'au ${formatDay(link.expiresOn)}` : undefined,
            done: link !== null,
            locked: !link && step === 'provider',
          },
          { id: 'trial', label: 'Essai', done: ready, locked: !link },
          {
            id: 'passwords',
            label: 'Mots de passe',
            detail: ready ? (live.required ? 'Désactivés' : 'Acceptés aussi') : undefined,
            done: ready && live.required,
            locked: !ready,
          },
        ]}
        assistant={assistant}
      >
        {step === 'provider' && (
          <ProviderStep provider={provider} onChange={setChosen} onNext={() => setStep('settings')} />
        )}
        {step === 'settings' && (
          <SettingsStep
            key={provider}
            provider={provider}
            link={link && providerOf(link) === provider ? link : null}
            callback={callback}
            onBack={() => setStep('provider')}
            onNext={(changed) => {
              if (changed) setResult(null); // le dernier essai portait sur d'autres réglages
              setStep('trial');
            }}
          />
        )}
        {step === 'trial' && link && (
          <TrialStep
            sso={sso}
            name={link.name}
            email={email}
            outcome={result}
            onBack={() => setStep('settings')}
            onNext={() => setStep('passwords')}
          />
        )}
        {step === 'passwords' && ready && (
          <PasswordsStep
            link={live}
            linked={sso.me.linked}
            onBack={() => setStep('trial')}
            onDone={close}
          />
        )}
      </Assistant>
    </>
  );
}
