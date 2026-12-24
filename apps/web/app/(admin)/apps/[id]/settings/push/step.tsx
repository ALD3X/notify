'use client';

import { ExternalLink, LoaderCircle } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import { FormError } from '@/components/form';
import type { AppDetails } from '@/lib/types';

/** Ce que reçoit chaque étape de l'assistant. */
export interface StepProps {
  app: AppDetails;
  onBack?: () => void;
  onNext: () => void;
}

interface Props {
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
export function Step({ title, intro, children, onBack, onSubmit, ...footer }: Props) {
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

/** Une page de Google ou d'Apple, ouverte à côté pour ne pas perdre l'assistant. */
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
