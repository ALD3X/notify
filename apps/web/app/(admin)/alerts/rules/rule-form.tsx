'use client';

import { useState, useTransition } from 'react';
import { Field, FormError, keepValues } from '@/components/form';
import { saveRule } from '@/lib/alert-actions';
import type { AlertChannel, AlertRule, AlertRuleInput, Role } from '@/lib/types';
import { Pick } from './choices';
import { NEW_RULE } from './new-rule';
import { RulePeople } from './rule-people';
import { RuleScope } from './rule-scope';
import { RuleSummary } from './rule-summary';
import { RuleTiming } from './rule-timing';

interface Props {
  apps: string[];
  roles: Role[];
  users: string[];
  channels: AlertChannel[];
  /** Absente quand on crée une règle. */
  rule?: AlertRule;
}

/** Qui prévenir, de quoi, et comment. */
export function RuleForm({ apps, roles, users, channels, rule }: Props) {
  const [draft, setDraft] = useState<AlertRuleInput>(rule ?? NEW_RULE);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  function change(part: Partial<AlertRuleInput>) {
    setDraft({ ...draft, ...part });
    setSaved(false);
  }

  function save() {
    startTransition(async () => {
      // L'identifiant n'est pas une donnée de la règle.
      const { id: _, ...input } = draft as AlertRule;
      const result = await saveRule(rule?.id, input);
      setError(result.error);
      setSaved(Boolean(result.saved));
    });
  }

  return (
    <form action={save} onReset={keepValues} className="form wide">
      <Field
        id="name"
        label="Nom"
        placeholder="Pannes, pour l'astreinte"
        maxLength={80}
        value={draft.name}
        onChange={(e) => change({ name: e.target.value })}
        autoComplete="off"
        required
        autoFocus={!rule}
      />

      <RuleScope draft={draft} onChange={change} apps={apps} />
      <RuleTiming draft={draft} onChange={change} />
      <RulePeople
        {...{ draft, roles, users, channels }}
        onChange={change}
        openUsers={rule ? rule.users.length > 0 : undefined}
      />

      <Pick
        type="checkbox"
        checked={draft.active}
        onChange={(active) => change({ active })}
        name="Règle active"
        note="Décochez pour la mettre en pause sans la perdre."
      />

      <RuleSummary draft={draft} roles={roles} channels={channels} />

      <FormError>{error}</FormError>
      <div className="submit">
        <button type="submit" disabled={pending}>
          {rule ? 'Enregistrer' : 'Créer la règle'}
        </button>
        <span role="status">{saved && !pending && 'Enregistré.'}</span>
      </div>
    </form>
  );
}
