import type { StepInfo } from '@/components/assistant';
import { formatDay } from '@/lib/microsoft';
import type { Sso } from '@/lib/types';

export type StepId = 'provider' | 'settings' | 'trial' | 'passwords';

/** Où en est la configuration, étape par étape. */
export function progress({ live, draft }: Sso, step: StepId | null): StepInfo<StepId>[] {
  const link = draft ?? live;
  const ready = live !== null && !draft;
  return [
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
  ];
}
