'use client';

import { Check, ExternalLink, LoaderCircle, type LucideIcon, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { FormError } from './form';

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

interface StepInfo<Id extends string> {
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

interface StepProps {
  title: string;
  intro?: ReactNode;
  children: ReactNode;
  onBack?: () => void;
  onSubmit: () => void;
  submit?: ReactNode;
  disabled?: boolean;
  pending?: boolean;
  /** Affiché près des boutons, donc visible même si l'étape défile. */
  error?: { error: string; link?: string };
  /** Une autre issue, à côté du bouton principal. */
  aside?: ReactNode;
  /** Le bouton principal de l'étape est dans son contenu. */
  secondary?: boolean;
}

/** Le cadre d'une étape : son titre, son contenu, et ses boutons toujours visibles. */
export function Step({ title, intro, children, onBack, onSubmit, ...footer }: StepProps) {
  const { submit = 'Continuer', disabled, pending, error, aside, secondary } = footer;
  const heading = useRef<HTMLHeadingElement>(null);
  // Un lecteur d'écran annonce ainsi la nouvelle étape.
  useEffect(() => heading.current?.focus(), [title]);

  return (
    <form
      className="step"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <div className="step-body">
        <h3 ref={heading} tabIndex={-1}>
          {title}
        </h3>
        {intro && <p className="intro">{intro}</p>}
        {children}
      </div>
      <footer>
        <div className="problem">
          <FormError>{error?.error}</FormError>
          {error?.link && (
            <ExternalButton href={error.link}>Ouvrir la page de Google</ExternalButton>
          )}
        </div>
        {onBack && (
          <button type="button" className="quiet" onClick={onBack}>
            Retour
          </button>
        )}
        {aside}
        <button
          type="submit"
          className={secondary ? 'secondary' : undefined}
          disabled={disabled || pending}
        >
          {pending && <LoaderCircle className="spin" aria-hidden />}
          {submit}
        </button>
      </footer>
    </form>
  );
}

/** Une page d'un autre site, ouverte à côté pour ne pas perdre l'assistant. */
export function ExternalButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="button secondary" href={href} target="_blank" rel="noreferrer">
      {children}
      <ExternalLink aria-label="(nouvel onglet)" />
    </a>
  );
}

interface TodoProps {
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}

/** Une chose à faire, dans une liste numérotée. */
export function Todo({ title, children, action }: TodoProps) {
  return (
    <li>
      <div>
        <strong>{title}</strong>
        {children}
      </div>
      {action}
    </li>
  );
}

interface ChoiceProps {
  icon: LucideIcon;
  name: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Le nom du groupe, si un seul choix est possible. */
  group?: string;
  /** Ce qu'il faut préciser une fois ce choix fait. */
  children?: ReactNode;
}

export function Choice(props: ChoiceProps) {
  const { icon: Icon, name, description, checked, onChange, group, children } = props;
  return (
    <div className="choice" data-checked={checked || undefined}>
      <label>
        <input
          type={group ? 'radio' : 'checkbox'}
          name={group}
          checked={checked}
          onChange={(e) => onChange(e.currentTarget.checked)}
        />
        <Icon aria-hidden />
        <span>
          <strong>{name}</strong>
          {description && <small>{description}</small>}
        </span>
      </label>
      {checked && children}
    </div>
  );
}
