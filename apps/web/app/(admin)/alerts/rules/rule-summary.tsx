import { describeRule } from '@/lib/alert-rules';
import { levelOf } from '@/lib/alerts';
import type { AlertChannel, AlertRuleInput, Role } from '@/lib/types';

interface Props {
  draft: AlertRuleInput;
  roles: Role[];
  channels: AlertChannel[];
}

/** La règle en toutes lettres, pour la relire avant de l'enregistrer. */
export function RuleSummary({ draft, roles, channels }: Props) {
  const { scope, who, when } = describeRule(draft, roles, channels);
  return (
    <dl className="rule-summary" aria-live="polite">
      <div>
        <dt>À partir de</dt>
        <dd>
          <span className={levelOf(draft.level).badge}>{levelOf(draft.level).name}</span>
        </dd>
      </div>
      <div>
        <dt>Sur</dt>
        <dd>{scope}</dd>
      </div>
      <div>
        <dt>Prévenir</dt>
        <dd>{who}</dd>
      </div>
      <div>
        <dt>Quand</dt>
        <dd>{when}</dd>
      </div>
    </dl>
  );
}
