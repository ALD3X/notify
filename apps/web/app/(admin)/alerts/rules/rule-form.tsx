'use client';

import { type ReactNode, useState, useTransition } from 'react';
import { Field, FormError, keepValues } from '@/components/form';
import { Link } from '@/components/link';
import { plural } from '@/lib/format';
import { saveRule } from '@/lib/alert-actions';
import { channelKindName, delay, describeRule, LEVELS, levelOf } from '@/lib/alerts';
import type { AlertChannel, AlertRule, AlertRuleInput, Role } from '@/lib/types';

const DELAYS = [0, 15, 30, 60];
const REPEATS = [15, 30, 60, 240];

const EMPTY: AlertRuleInput = {
  name: '',
  active: true,
  level: 'error',
  everywhere: true,
  service: false,
  apps: [],
  afterMinutes: 0,
  repeatMinutes: null,
  roles: [],
  users: [],
  byEmail: true,
  byPush: true,
  channels: [],
};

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
  const [draft, setDraft] = useState<AlertRuleInput>(rule ?? EMPTY);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  function change(part: Partial<AlertRuleInput>) {
    setDraft({ ...draft, ...part });
    setSaved(false);
  }

  /** Une case dans une liste : apps, rôles, personnes ou salons. */
  const box = (list: 'apps' | 'roles' | 'users' | 'channels', id: string, name: string, note?: string) => (
    <Pick
      key={id}
      type="checkbox"
      checked={draft[list].includes(id)}
      onChange={(on) =>
        change({ [list]: on ? [...draft[list], id] : draft[list].filter((x) => x !== id) })
      }
      name={name}
      note={note}
    />
  );

  function save() {
    startTransition(async () => {
      // L'identifiant n'est pas une donnée de la règle.
      const { id: _, ...input } = draft as AlertRule;
      const result = await saveRule(rule?.id, input);
      setError(result.error);
      setSaved(Boolean(result.saved));
    });
  }

  const people = draft.roles.length + draft.users.length > 0;
  const { scope, who, when } = describeRule(draft, roles, channels);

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

      <Group title="À partir de quel niveau ?">
        {LEVELS.map(({ id, name, meaning }) => (
          <Pick
            key={id}
            type="radio"
            group="level"
            checked={draft.level === id}
            onChange={() => change({ level: id })}
            name={name}
            note={meaning}
          />
        ))}
      </Group>

      <Group title="Sur quoi ?">
        <Pick
          type="radio"
          group="scope"
          checked={draft.everywhere}
          onChange={() => change({ everywhere: true })}
          name="Toutes les apps et le service"
          note="Y compris les prochaines apps."
        />
        <Pick
          type="radio"
          group="scope"
          checked={!draft.everywhere}
          onChange={() => change({ everywhere: false })}
          name="Seulement ce que je choisis"
        />
        {!draft.everywhere && (
          <div className="sub-picks">
            {apps.map((app) => box('apps', app, app))}
            <Pick
              type="checkbox"
              checked={draft.service}
              onChange={(service) => change({ service })}
              name="Le service lui-même"
              note="La clé SendGrid, Redis, une file arrêtée."
            />
          </div>
        )}
      </Group>

      <div className="pair">
        <Choice
          id="after"
          label="Quand prévenir ?"
          value={draft.afterMinutes}
          onChange={(afterMinutes) => change({ afterMinutes })}
          options={DELAYS.map((minutes) => [
            minutes,
            minutes ? `Après ${delay(minutes)} sans prise en charge` : 'Tout de suite',
          ])}
        />
        <Choice
          id="repeat"
          label="Relancer ?"
          value={draft.repeatMinutes ?? 0}
          onChange={(minutes) => change({ repeatMinutes: minutes || null })}
          options={[
            [0, 'Non'],
            ...REPEATS.map((minutes): [number, string] => [
              minutes,
              `Toutes les ${minutes === 60 ? 'heures' : delay(minutes)}`,
            ]),
          ]}
        />
      </div>

      <Group
        title="Quelles personnes ?"
        note="Chacune ne reçoit que les alertes des apps qu'elle peut lire, et celles du service si elle peut les lire toutes."
      >
        {roles.map((role) =>
          box('roles', role.id, role.name, plural(role.users.length, 'personne', 'personnes')),
        )}
        <details className="more" open={rule ? rule.users.length > 0 : undefined}>
          <summary>Choisir des personnes une par une</summary>
          <div className="sub-picks">{users.map((email) => box('users', email, email))}</div>
        </details>
      </Group>
      {people && (
        <Group title="Comment les prévenir ?">
          <Pick
            type="checkbox"
            checked={draft.byEmail}
            onChange={(byEmail) => change({ byEmail })}
            name="Par email"
          />
          <Pick
            type="checkbox"
            checked={draft.byPush}
            onChange={(byPush) => change({ byPush })}
            name="Par push"
            note="Sur les appareils que chacune ajoute dans son compte."
          />
        </Group>
      )}

      <Group title="Quels salons ?">
        {channels.length ? (
          channels.map((channel) =>
            box('channels', channel.id, channel.name, channelKindName[channel.kind]),
          )
        ) : (
          <p className="hint">
            Aucun salon pour l&apos;instant.{' '}
            <Link href="/alerts/settings">Ajouter Teams, Slack ou un webhook</Link>
          </p>
        )}
      </Group>

      <Pick
        type="checkbox"
        checked={draft.active}
        onChange={(active) => change({ active })}
        name="Règle active"
        note="Décochez pour la mettre en pause sans la perdre."
      />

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

function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <fieldset className="picks">
      <legend>{title}</legend>
      {note && <p className="hint">{note}</p>}
      {children}
    </fieldset>
  );
}

interface PickProps {
  type: 'checkbox' | 'radio';
  /** Réunit les choix qui s'excluent. */
  group?: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  name: string;
  note?: string;
}

function Pick({ type, group, checked, onChange, name, note }: PickProps) {
  return (
    <label className="pick">
      <input
        type={type}
        name={group}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        <strong>{name}</strong>
        {note && <small>{note}</small>}
      </span>
    </label>
  );
}

interface ChoiceProps {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  options: [number, string][];
}

function Choice({ id, label, value, onChange, options }: ChoiceProps) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {options.map(([option, name]) => (
          <option key={option} value={option}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
}
