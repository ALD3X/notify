import { Field } from '@/components/form';

interface Props {
  variables: string[];
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
}

/** De quoi remplir les variables de l'aperçu et du test. */
export function SampleValues({ variables, values, onChange }: Props) {
  if (!variables.length) {
    return (
      <p className="hint">
        Écrivez <code>{'{{prenom}}'}</code> dans un texte : il sera remplacé par la
        valeur que l&apos;app envoie.
      </p>
    );
  }
  return (
    <div className="form values">
      <h3>Valeurs d&apos;exemple</h3>
      {variables.map((name) => (
        <Field
          key={name}
          id={`value-${name}`}
          label={name}
          value={values[name] ?? ''}
          onChange={(e) => onChange({ ...values, [name]: e.target.value })}
          autoComplete="off"
        />
      ))}
    </div>
  );
}
