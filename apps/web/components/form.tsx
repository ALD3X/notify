import type { ComponentProps, FormEvent, ReactNode } from 'react';

/**
 * Pour le onReset d'un formulaire dont React gère les valeurs. React vide tout formulaire
 * après son envoi : les cases et les listes n'afficheraient plus ce qui vient d'être
 * enregistré.
 */
export const keepValues = (event: FormEvent) => event.preventDefault();

interface FieldProps extends ComponentProps<'input'> {
  id: string;
  label: string;
  hint?: ReactNode;
}

/** Un champ, son libellé et son aide. name vaut id par défaut. */
export function Field({ label, hint, ...input }: FieldProps) {
  const hintId = hint ? `${input.id}-hint` : undefined;
  return (
    <div className="field">
      <label htmlFor={input.id}>{label}</label>
      <input name={input.id} aria-describedby={hintId} {...input} />
      {hint && <p id={hintId}>{hint}</p>}
    </div>
  );
}

interface TextAreaProps extends ComponentProps<'textarea'> {
  id: string;
  label: string;
  hint?: ReactNode;
}

/** Plusieurs lignes, leur libellé et leur aide. */
export function TextArea({ label, hint, ...input }: TextAreaProps) {
  const hintId = hint ? `${input.id}-hint` : undefined;
  return (
    <div className="field">
      <label htmlFor={input.id}>{label}</label>
      <textarea aria-describedby={hintId} {...input} />
      {hint && <p id={hintId}>{hint}</p>}
    </div>
  );
}

/** Une case à cocher, son libellé et son aide. */
export function Check({ label, hint, ...input }: FieldProps) {
  const hintId = hint ? `${input.id}-hint` : undefined;
  return (
    <div className="field">
      <label className="check">
        <input type="checkbox" name={input.id} aria-describedby={hintId} {...input} />
        {label}
      </label>
      {hint && <p id={hintId}>{hint}</p>}
    </div>
  );
}

/** Un mot de passe à choisir. L'API contrôle aussi sa longueur. */
export function NewPassword({ label, autoFocus }: { label: string; autoFocus?: boolean }) {
  return (
    <Field
      id="password"
      label={label}
      hint="12 caractères au moins. Une phrase est plus facile à retenir."
      type="password"
      autoComplete="new-password"
      minLength={12}
      maxLength={200}
      required
      autoFocus={autoFocus}
    />
  );
}

/** Toujours présent dans la page : un lecteur d'écran annonce ainsi l'erreur. */
export function FormError({ children }: { children?: ReactNode }) {
  return (
    <p role="alert" className="form-error">
      {children}
    </p>
  );
}
