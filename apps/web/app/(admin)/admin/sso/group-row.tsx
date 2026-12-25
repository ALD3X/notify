import { X } from 'lucide-react';
import { Field } from '@/components/form';
import type { Role, SsoGroup } from '@/lib/types';

interface Props {
  row: SsoGroup & { key: number };
  /** Sa place dans la liste, à partir de 1. */
  rank: number;
  roles: Pick<Role, 'id' | 'name'>[];
  /** Microsoft désigne un groupe par un identifiant, pas par son nom. */
  microsoft: boolean;
  onChange: (part: Partial<SsoGroup>) => void;
  onRemove: () => void;
}

export function GroupRow({ row, rank, roles, microsoft, onChange, onRemove }: Props) {
  return (
    <fieldset className="group-row">
      <legend className="hidden">{row.name || `Groupe ${rank}`}</legend>
      <Field
        id={`group-name-${row.key}`}
        label="Nom du groupe"
        placeholder="Équipe support"
        maxLength={60}
        value={row.name}
        onChange={(e) => onChange({ name: e.target.value })}
        required
      />
      <Field
        id={`group-id-${row.key}`}
        label={microsoft ? "ID d'objet du groupe" : 'Identifiant du groupe'}
        placeholder={microsoft ? '00000000-0000-0000-0000-000000000000' : 'support'}
        maxLength={200}
        autoCapitalize="none"
        spellCheck={false}
        value={row.group}
        onChange={(e) => onChange({ group: e.target.value.trim() })}
        required
      />
      <div className="field">
        <label htmlFor={`group-role-${row.key}`}>Rôle donné</label>
        <select
          id={`group-role-${row.key}`}
          value={row.role}
          onChange={(e) => onChange({ role: e.target.value })}
          required
        >
          <option value="">Choisir</option>
          {roles.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <button
        type="button"
        className="quiet"
        aria-label={`Retirer ${row.name || 'ce groupe'}`}
        onClick={onRemove}
      >
        <X aria-hidden />
      </button>
    </fieldset>
  );
}
