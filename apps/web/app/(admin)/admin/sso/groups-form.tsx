'use client';

import { Plus } from 'lucide-react';
import { useState, useTransition } from 'react';
import { FormError, keepValues } from '@/components/form';
import { saveSsoGroups } from '@/lib/sso-actions';
import type { Role, SsoGroup } from '@/lib/types';
import { GroupRow } from './group-row';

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
        <GroupRow
          key={row.key}
          row={row}
          rank={i + 1}
          roles={roles}
          microsoft={microsoft}
          onChange={(part) => change(row.key, part)}
          onRemove={() => setRows(rows.filter(({ key }) => key !== row.key))}
        />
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
