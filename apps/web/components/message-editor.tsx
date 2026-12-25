'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { delay } from '@/lib/alert-rules';
import { saveMessage } from '@/lib/message-actions';
import { notifySnippet } from '@/lib/snippet';
import type { Hours, Message } from '@/lib/types';
import { usePreview } from '@/lib/use-preview';
import { findVariables } from '@/lib/variables';
import { CopyBlock } from '@/components/copy-block';
import { DeleteMessage } from '@/components/delete-message';
import { Check, Field, FormError, keepValues } from '@/components/form';
import { Link } from '@/components/link';
import { type Draft, same, toDraft, toMessage } from '@/components/message-draft';
import { Channel, EmailFields, ShortFields } from '@/components/message-fields';
import { MessagePreview } from '@/components/message-preview';
import { MessageTest } from '@/components/message-test';
import { MessageVersions, type PastVersion } from '@/components/message-versions';
import { Panel } from '@/components/page';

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

const DELAYS = [5, 10, 15, 30, 60, 120, 240, 1440];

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
