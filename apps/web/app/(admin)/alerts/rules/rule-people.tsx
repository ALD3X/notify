import { Link } from '@/components/link';
import { channelKindName } from '@/lib/alert-rules';
import { plural } from '@/lib/format';
import type { AlertChannel, AlertRuleInput, Role } from '@/lib/types';
import { Group, Pick } from './choices';
import { RuleBox } from './rule-box';

interface Props {
  draft: AlertRuleInput;
  onChange: (part: Partial<AlertRuleInput>) => void;
  roles: Role[];
  users: string[];
  channels: AlertChannel[];
  /** Montre d'emblée les personnes choisies une par une. */
  openUsers?: boolean;
}

/** Qui prévenir, et comment. */
export function RulePeople({ draft, onChange, roles, users, channels, openUsers }: Props) {
  const people = draft.roles.length + draft.users.length > 0;
  return (
    <>
      <Group
        title="Quelles personnes ?"
        note="Chacune ne reçoit que les alertes des apps qu'elle peut lire, et celles du service si elle peut les lire toutes."
      >
        {roles.map(({ id, name, users: members }) => (
          <RuleBox
            key={id}
            {...{ draft, onChange, id, name }}
            list="roles"
            note={plural(members.length, 'personne', 'personnes')}
          />
        ))}
        <details className="more" open={openUsers}>
          <summary>Choisir des personnes une par une</summary>
          <div className="sub-picks">
            {users.map((email) => (
              <RuleBox key={email} {...{ draft, onChange }} list="users" id={email} name={email} />
            ))}
          </div>
        </details>
      </Group>
      {people && (
        <Group title="Comment les prévenir ?">
          <Pick
            type="checkbox"
            checked={draft.byEmail}
            onChange={(byEmail) => onChange({ byEmail })}
            name="Par email"
          />
          <Pick
            type="checkbox"
            checked={draft.byPush}
            onChange={(byPush) => onChange({ byPush })}
            name="Par push"
            note="Sur les appareils que chacune ajoute dans son compte."
          />
        </Group>
      )}

      <Group title="Quels salons ?">
        {channels.length ? (
          channels.map(({ id, name, kind }) => (
            <RuleBox
              key={id}
              {...{ draft, onChange, id, name }}
              list="channels"
              note={channelKindName[kind]}
            />
          ))
        ) : (
          <p className="hint">
            Aucun salon pour l&apos;instant.{' '}
            <Link href="/alerts/settings">Ajouter Teams, Slack ou un webhook</Link>
          </p>
        )}
      </Group>
    </>
  );
}
