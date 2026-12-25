import type { ComponentProps, FormEvent, ReactNode } from 'react';
import type { Provider } from '@/lib/types';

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

interface SelectProps {
  id: string;
  label: string;
  /** Valeur puis nom affiché. */
  options: string[][];
  value?: string;
  /** Le choix vide. */
  any?: string;
}

/** Un filtre : le choix vide ne filtre rien. */
export function Select({ id, label, options, value = '', any = 'Tous' }: SelectProps) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} name={id} defaultValue={value}>
        <option value="">{any}</option>
        {options.map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
    </div>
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

interface SenderProps {
  name?: string;
  email?: string;
  /** Ce qui envoie les emails de l'app. */
  provider?: Provider;
}

export function SenderFields({ name, email, provider = 'sendgrid' }: SenderProps) {
  const microsoft = provider === 'microsoft';
  return (
    <>
      <Field
        id="senderName"
        label="Nom de l'expéditeur"
        hint={
          microsoft
            ? 'Affiché en tête des emails. Les messageries montrent plutôt le nom que la boîte porte chez Microsoft.'
            : 'Affiché dans la boîte mail du destinataire.'
        }
        placeholder="Ma Boutique"
        defaultValue={name}
        maxLength={80}
      />
      <Field
        id="senderEmail"
        label="Adresse de l'expéditeur"
        hint={
          microsoft
            ? "Une boîte de l'entreprise, parmi les adresses Microsoft 365 ouvertes à cette app."
            : 'Son domaine doit être authentifié dans SendGrid, sinon les emails sont refusés.'
        }
        type="email"
        placeholder="no-reply@boutique.fr"
        defaultValue={email}
        required
      />
    </>
  );
}
