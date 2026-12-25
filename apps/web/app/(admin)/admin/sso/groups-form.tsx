'use client';

import { Plus, X } from 'lucide-react';
import { useState, useTransition } from 'react';
import { Field, FormError, keepValues } from '@/components/form';
import { saveSsoGroups } from '@/lib/sso-actions';
import type { Role, SsoGroup } from '@/lib/types';

type Row = SsoGroup & { key: number };

const bare = (rows: SsoGroup[]) => rows.map(({ group, name, role }) => ({ group, name, role }));

interface Props {
  groups: SsoGroup[];
  roles: Pick<Role, 'id' | 'name'>[];
  /** Microsoft désigne un groupe par un identifiant, pas par son nom. */
  microsoft: boolean;
}

export function GroupsForm({ groups, roles, microsoft }: Props) {
  const [rows, setRows] = useState<Row[]>(() => groups.map((group, key) => ({ ...group, key })));
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const order = (list: SsoGroup[]) => JSON.stringify(bare(list).map((g) => JSON.stringify(g)).sort());
  const dirty = order(rows) !== order(groups);

  const change = (key: number, part: Partial<SsoGroup>) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...part } : row)));
  const add = () =>
    setRows([...rows, { group: '', name: '', role: '', key: Math.max(0, ...rows.map((r) => r.key)) + 1 }]);
  const save = () =>
    startTransition(async () => {
      const res = await saveSsoGroups(bare(rows));
      setError(res.ok ? undefined : res.error);
      setSaved(res.ok);
    });

  return (
    <form action={save} onReset={keepValues} className="form wide">
      {rows.map((row, i) => (
        <fieldset key={row.key} className="group-row">
          <legend className="hidden">{row.name || `Groupe ${i + 1}`}</legend>
          <Field
            id={`group-name-${row.key}`}
            label="Nom du groupe"
            placeholder="Équipe support"
            maxLength={60}
            value={row.name}
            onChange={(e) => change(row.key, { name: e.target.value })}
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
            onChange={(e) => change(row.key, { group: e.target.value.trim() })}
            required
          />
          <div className="field">
            <label htmlFor={`group-role-${row.key}`}>Rôle donné</label>
            <select
              id={`group-role-${row.key}`}
              value={row.role}
              onChange={(e) => change(row.key, { role: e.target.value })}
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
            onClick={() => setRows(rows.filter(({ key }) => key !== row.key))}
          >
            <X aria-hidden />
          </button>
        </fieldset>
      ))}
      <FormError>{error}</FormError>
      <div className="submit">
        {(rows.length > 0 || dirty) && (
          <button type="submit" disabled={pending || !dirty}>
            Enregistrer
          </button>
        )}
        <button type="button" className="secondary" onClick={add}>
          <Plus aria-hidden />
          Ajouter un groupe
        </button>
        <span role="status">{saved && !dirty && !pending && 'Enregistré.'}</span>
      </div>
    </form>
  );
}
