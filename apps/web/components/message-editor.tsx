'use client';

import { useRouter } from 'next/navigation';
import { type ReactNode, useState, useTransition } from 'react';
import { CopyBlock } from '@/components/copy-block';
import { DeleteMessage } from '@/components/delete-message';
import { Check, Field, FormError, keepValues, TextArea } from '@/components/form';
import { Link } from '@/components/link';
import { MessagePreview } from '@/components/message-preview';
import { MessageTest } from '@/components/message-test';
import { MessageVersions, type PastVersion } from '@/components/message-versions';
import { Panel } from '@/components/page';
import { delay } from '@/lib/alerts';
import { saveMessage } from '@/lib/app-actions';
import { notifySnippet } from '@/lib/snippet';
import type { Content, EmailInput, Format, Group, Hours, Message, MessageInput } from '@/lib/types';
import { usePreview } from '@/lib/use-preview';
import { findVariables } from '@/lib/variables';

interface Props {
  app: string;
  /** Nom affiché comme expéditeur dans l'aperçu. */
  sender: string;
  /** Les horaires de l'app. null : à toute heure. */
  hours: Hours | null;
  /** Le service a une adresse publique, où mener un lien de désinscription. */
  canUnsubscribe: boolean;
  /** Absent quand on crée un message. */
  message?: Message;
  versions?: PastVersion[];
  /** Événements qui ont déjà un message. */
  taken?: string[];
  canDelete?: boolean;
}

const NEW_EMAIL: EmailInput = { title: '', body: '', format: 'text', button: null };
const EMPTY: Content = { title: '', body: '' };
const NEW_GROUP: Group = { minutes: 15, title: '' };
const DELAYS = [5, 10, 15, 30, 60, 120, 240, 1440];

/** Ce que contient le formulaire. Un canal décoché garde son texte, au cas où. */
interface Draft {
  anytime: boolean;
  link: string;
  /** La personne peut le refuser, sous ce nom. */
  optional: boolean;
  label: string;
  grouped: boolean;
  group: Group;
  emailOn: boolean;
  email: EmailInput;
  pushOn: boolean;
  push: Content;
  inboxOn: boolean;
  inbox: Content;
}

const toDraft = (message?: MessageInput): Draft => ({
  anytime: message?.anytime ?? false,
  link: message?.link ?? '',
  optional: Boolean(message?.label),
  label: message?.label ?? '',
  grouped: Boolean(message?.group),
  group: message?.group ?? NEW_GROUP,
  emailOn: !message || message.email !== null,
  email: message?.email ?? NEW_EMAIL,
  pushOn: Boolean(message?.push),
  push: message?.push ?? EMPTY,
  inboxOn: Boolean(message?.inbox),
  inbox: message?.inbox ?? EMPTY,
});

/** Le message à enregistrer, sans ce que l'API ignorerait. */
const toMessage = ({ email, ...draft }: Draft): MessageInput => ({
  anytime: draft.anytime,
  link: draft.link.trim() || null,
  label: (draft.optional && draft.label.trim()) || null,
  // La cloche ne dérange pas : elle montre chaque message.
  group: draft.grouped && (draft.emailOn || draft.pushOn) ? draft.group : null,
  email: draft.emailOn
    ? { ...email, button: (email.format === 'text' && email.button?.trim()) || null }
    : null,
  push: draft.pushOn ? draft.push : null,
  inbox: draft.inboxOn ? draft.inbox : null,
});

const same = (a: MessageInput, b: MessageInput) =>
  Object.entries(a).every(([key, value]) => {
    const other = b[key as keyof MessageInput];
    return JSON.stringify(sorted(value)) === JSON.stringify(sorted(other));
  });
const sorted = (value: unknown) =>
  value && typeof value === 'object' ? Object.entries(value).sort() : value;

export function MessageEditor({
  app,
  sender,
  hours,
  canUnsubscribe,
  message,
  versions = [],
  taken = [],
  canDelete,
}: Props) {
  const router = useRouter();
  const [event, setEvent] = useState(message?.event ?? '');
  const [form, setForm] = useState(() => toDraft(message));
  const [values, setValues] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<{ error: string; link?: string }>();
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  const change = (part: Partial<Draft>) => setForm({ ...form, ...part });
  const { email, push, inbox, link, anytime } = form;
  const draft = toMessage(form);
  const dirty = !message || !same(draft, message);
  const variables = findVariables(
    ...[draft.email, draft.push, draft.inbox].flatMap((c) => (c ? [c.title, c.body] : [])),
    draft.email?.button ?? '',
    draft.group?.title.replace(/\{\{\s*nombre\s*\}\}/g, '') ?? '', // compté par le service
    link,
  );
  // Une variable sans valeur d'exemple reste visible telle quelle.
  const data = Object.fromEntries(
    variables.map((name) => [name, values[name] || `{{${name}}}`]),
  );
  const { anytime: _, group: __, ...content } = draft;
  const { preview, error: previewError } = usePreview(app, { ...content, data });

  function save() {
    if (!message && taken.includes(event)) {
      setFailure({ error: `L'événement ${event} a déjà un message.` });
      return;
    }
    startTransition(async () => {
      const result = await saveMessage(app, event, draft);
      setFailure(result.ok ? undefined : result);
      setSaved(result.ok);
      if (result.ok && !message) {
        router.push(`/apps/${app}/messages/${encodeURIComponent(event)}`);
      }
    });
  }

  return (
    <>
      <div className="editor">
        <Panel title={message ? message.event : 'Nouveau message'}>
          <form action={save} onReset={keepValues} className="form">
            {!message && (
              <Field
                id="event"
                label="Événement"
                hint="Le nom que l'app enverra. Lettres sans accent, chiffres, points et tirets."
                placeholder="order.shipped"
                pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]*"
                maxLength={80}
                value={event}
                onChange={(e) => setEvent(e.target.value)}
                autoComplete="off"
                required
                autoFocus
              />
            )}
            <Channel
              name="Envoyer un email"
              on={form.emailOn}
              onToggle={(emailOn) => change({ emailOn })}
            >
              <EmailFields email={email} onChange={(email) => change({ email })} />
            </Channel>
            <Channel
              name="Envoyer un push"
              on={form.pushOn}
              onToggle={(pushOn) => change({ pushOn })}
            >
              <ShortFields id="push" content={push} onChange={(push) => change({ push })} />
            </Channel>
            <Channel
              name="Afficher dans la cloche de l'app"
              on={form.inboxOn}
              // Le plus souvent, c'est le même texte que le push.
              onToggle={(inboxOn) =>
                change({ inboxOn, inbox: form.pushOn && !inbox.title ? push : inbox })
              }
            >
              <ShortFields id="inbox" content={inbox} onChange={(inbox) => change({ inbox })} />
            </Channel>
            <Field
              id="link"
              label="Page à ouvrir (facultatif)"
              hint="Quand la personne touche la notification ou le bouton de l'email. Une page de votre site, ou une adresse complète."
              placeholder="/commandes/{{numero}}"
              maxLength={1000}
              value={link}
              onChange={(e) => change({ link: e.target.value })}
              autoComplete="off"
              spellCheck={false}
            />
            <Check
              id="optional"
              label="Les personnes peuvent refuser ce message"
              hint="À cocher pour une promotion ou un rappel, pas pour une confirmation de commande."
              checked={form.optional}
              onChange={(e) => change({ optional: e.target.checked })}
            />
            {form.optional && (
              <Field
                id="label"
                label="Nom affiché aux personnes"
                hint={
                  canUnsubscribe
                    ? "Un lien pour se désinscrire s'ajoute au bas de l'email."
                    : "Le service n'a pas d'adresse publique (PUBLIC_URL) : l'email part sans lien pour se désinscrire."
                }
                placeholder="Promotions et nouveautés"
                maxLength={60}
                value={form.label}
                onChange={(e) => change({ label: e.target.value })}
                autoComplete="off"
                required
              />
            )}
            {(form.emailOn || form.pushOn) && (
              <Check
                id="grouped"
                label="Regrouper ceux qui se suivent"
                hint="Pour des commentaires ou des mentions : la personne reçoit un seul message au lieu de plusieurs."
                checked={form.grouped}
                onChange={(e) => change({ grouped: e.target.checked })}
              />
            )}
            {draft.group && (
              <>
                <div className="field">
                  <label htmlFor="groupMinutes">Attendre les suivants pendant</label>
                  <select
                    id="groupMinutes"
                    value={form.group.minutes}
                    onChange={(e) =>
                      change({ group: { ...form.group, minutes: Number(e.target.value) } })
                    }
                  >
                    {[...new Set([...DELAYS, form.group.minutes])]
                      .sort((a, b) => a - b)
                      .map((minutes) => (
                        <option key={minutes} value={minutes}>
                          {delay(minutes)}
                        </option>
                      ))}
                  </select>
                </div>
                <Field
                  id="groupTitle"
                  label="Titre du message regroupé"
                  hint="{{nombre}} est compté pour vous. La liste des messages réunis s'affiche dessous. S'il n'y en a qu'un, il part tel quel."
                  placeholder="{{nombre}} nouveaux commentaires"
                  maxLength={100}
                  value={form.group.title}
                  onChange={(e) => change({ group: { ...form.group, title: e.target.value } })}
                  autoComplete="off"
                  required
                />
              </>
            )}
            {hours && (
              <Check
                id="anytime"
                label="Envoyer à toute heure"
                hint={`À cocher pour un message urgent, comme un code de connexion. Sinon, il part entre ${hours.from} et ${hours.to}.`}
                checked={anytime}
                onChange={(e) => change({ anytime: e.target.checked })}
              />
            )}
            <FormError>
              {failure?.error}{' '}
              {failure?.link && <Link href={failure.link}>Ouvrir ce réglage</Link>}
            </FormError>
            <div className="submit">
              <button type="submit" disabled={pending || !dirty}>
                Enregistrer
              </button>
              <span role="status">{saved && !dirty && 'Enregistré.'}</span>
              {message && canDelete && <DeleteMessage app={app} event={message.event} />}
            </div>
          </form>
        </Panel>

        <Panel title="Aperçu">
          {preview && <MessagePreview {...preview} sender={sender} />}
          <FormError>{previewError}</FormError>
          {variables.length > 0 ? (
            <div className="form values">
              <h3>Valeurs d&apos;exemple</h3>
              {variables.map((name) => (
                <Field
                  key={name}
                  id={`value-${name}`}
                  label={name}
                  value={values[name] ?? ''}
                  onChange={(e) => setValues({ ...values, [name]: e.target.value })}
                  autoComplete="off"
                />
              ))}
            </div>
          ) : (
            <p className="hint">
              Écrivez <code>{'{{prenom}}'}</code> dans un texte : il sera remplacé par la
              valeur que l&apos;app envoie.
            </p>
          )}
        </Panel>
      </div>

      {message && (
        <>
          <Panel
            title="Envoyer un test"
            description="Avec les valeurs d'exemple ci-dessus. Le test suit le même chemin qu'un vrai envoi et compte dans les statistiques."
          >
            <MessageTest
              app={app}
              event={event}
              email={message.email !== null}
              user={message.push !== null || message.inbox !== null}
              data={data}
              dirty={dirty}
            />
          </Panel>
          <Panel
            title="Dans l'app"
            description="À coller dans son backend, avec la fonction notify de client/notify.ts. idempotencyKey doit être propre à chaque cas : un appel rejoué ne part pas deux fois."
          >
            <CopyBlock
              label="Code à copier"
              text={notifySnippet(event, message.email !== null, variables)}
            />
          </Panel>
          {versions.length > 1 && (
            <Panel
              title="Versions précédentes"
              description="Reprenez une version dans l'éditeur, puis enregistrez pour la remettre en service."
            >
              <MessageVersions
                app={app}
                event={message.event}
                versions={versions}
                onLoad={(content) => {
                  setForm(toDraft(content));
                  setFailure(undefined);
                }}
              />
            </Panel>
          )}
        </>
      )}
    </>
  );
}

interface ChannelProps {
  name: string;
  on: boolean;
  onToggle: (on: boolean) => void;
  children: ReactNode;
}

function Channel({ name, on, onToggle, children }: ChannelProps) {
  return (
    <fieldset>
      <legend>
        <label className="check">
          <input type="checkbox" checked={on} onChange={(e) => onToggle(e.target.checked)} />
          {name}
        </label>
      </legend>
      {on && children}
    </fieldset>
  );
}

interface EmailFieldsProps {
  email: EmailInput;
  onChange: (email: EmailInput) => void;
}

function EmailFields({ email, onChange }: EmailFieldsProps) {
  const simple = email.format === 'text';
  return (
    <>
      <Field
        id="emailTitle"
        label="Objet"
        placeholder="Commande {{numero}} expédiée"
        maxLength={200}
        value={email.title}
        onChange={(e) => onChange({ ...email, title: e.target.value })}
        required
      />
      <div className="field">
        <label htmlFor="emailFormat">Mise en forme</label>
        <select
          id="emailFormat"
          value={email.format}
          onChange={(e) => onChange({ ...email, format: e.target.value as Format })}
        >
          <option value="text">Texte simple, habillé aux couleurs de l&apos;app</option>
          <option value="html">HTML, envoyé tel quel</option>
        </select>
      </div>
      <TextArea
        id="emailBody"
        label={simple ? 'Contenu' : 'Contenu HTML'}
        hint={
          simple
            ? '**gras**, [un lien](https://boutique.fr), - pour une liste, # pour un titre.'
            : undefined
        }
        className={simple ? 'prose' : undefined}
        rows={9}
        spellCheck={simple}
        placeholder={simple ? 'Bonjour {{prenom}},' : '<p>Bonjour {{prenom}},</p>'}
        value={email.body}
        onChange={(e) => onChange({ ...email, body: e.target.value })}
        required
      />
      {simple && (
        <Field
          id="emailButton"
          label="Bouton (facultatif)"
          hint="Il ouvre la page indiquée plus bas."
          placeholder="Suivre mon colis"
          maxLength={60}
          value={email.button ?? ''}
          onChange={(e) => onChange({ ...email, button: e.target.value })}
          autoComplete="off"
        />
      )}
    </>
  );
}

interface ShortFieldsProps {
  id: 'push' | 'inbox';
  content: Content;
  onChange: (content: Content) => void;
}

/** Un titre et une phrase, pour un push ou pour la cloche. */
function ShortFields({ id, content, onChange }: ShortFieldsProps) {
  return (
    <>
      <Field
        id={`${id}Title`}
        label="Titre"
        placeholder="Colis expédié"
        maxLength={100}
        value={content.title}
        onChange={(e) => onChange({ ...content, title: e.target.value })}
        required
      />
      <Field
        id={`${id}Body`}
        label="Texte"
        placeholder="La commande {{numero}} est en route."
        maxLength={1000}
        value={content.body}
        onChange={(e) => onChange({ ...content, body: e.target.value })}
        required
      />
    </>
  );
}
