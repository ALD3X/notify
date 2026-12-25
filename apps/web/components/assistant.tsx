'use client';

import { Check, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useAssistant } from '@/components/use-assistant';

export interface StepInfo<Id extends string> {
  id: Id;
  label: string;
  /** Ce qu'elle a donné. */
  detail?: string;
  done: boolean;
  /** Une étape précédente doit d'abord être faite. */
  locked: boolean;
}

interface AssistantProps<Id extends string> {
  title: string;
  /** Ce que l'assistant prépare. */
  subject: string;
  steps: StepInfo<Id>[];
  assistant: ReturnType<typeof useAssistant<Id>>;
  /** L'étape en cours. */
  children: ReactNode;
}

/** Une fenêtre : les étapes à gauche, une seule tâche à droite. */
export function Assistant<Id extends string>(props: AssistantProps<Id>) {
  const { title, subject, steps, assistant, children } = props;
  const { dialog, step, setStep, close } = assistant;
  return (
    <dialog
      ref={dialog}
      className="assistant"
      aria-labelledby="assistant-title"
      onClose={() => setStep(null)}
    >
      {step && (
        <>
          <div className="rail">
            <h2 id="assistant-title">{title}</h2>
            <p>{subject}</p>
            <ol>
              {steps.map(({ id, label, detail, done, locked }, i) => (
                <li key={id}>
                  <button
                    type="button"
                    aria-current={id === step ? 'step' : undefined}
                    data-done={done || undefined}
                    disabled={locked}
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
          {children}
          <button type="button" className="quiet close" aria-label="Fermer" onClick={close}>
            <X aria-hidden />
          </button>
        </>
      )}
    </dialog>
  );
}
