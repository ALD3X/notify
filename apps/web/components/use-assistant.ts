'use client';

import { useRef, useState } from 'react';

/** Un assistant s'ouvre sur une étape. step vaut null quand il est fermé. */
export function useAssistant<Id extends string>() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<Id | null>(null);
  return {
    dialog,
    step,
    setStep,
    open(at: Id) {
      dialog.current?.showModal();
      setStep(at); // après l'ouverture : l'étape prend alors le focus
    },
    close: () => dialog.current?.close(),
  };
}
