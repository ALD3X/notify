import type { ComponentProps } from 'react';
import { Field } from './form';

/** Un code du téléphone. Le navigateur propose celui de son gestionnaire de mots de passe. */
export const CodeField = (props: Partial<ComponentProps<typeof Field>>) => (
  <Field
    id="code"
    label="Code"
    autoComplete="one-time-code"
    spellCheck={false}
    className="code"
    placeholder="123456"
    maxLength={20}
    required
    {...props}
  />
);
