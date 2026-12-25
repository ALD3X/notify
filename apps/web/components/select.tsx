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
