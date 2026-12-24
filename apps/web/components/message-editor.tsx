'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { CopyBlock } from '@/components/copy-block';
import { DeleteMessage } from '@/components/delete-message';
import { Check, Field, FormError, keepValues } from '@/components/form';
import { MessagePreview } from '@/components/message-preview';
import { MessageTest } from '@/components/message-test';
import { Panel } from '@/components/page';
import { saveMessage } from '@/lib/app-actions';
import { notifySnippet } from '@/lib/snippet';
import type { Content, Hours, Message, MessageInput } from '@/lib/types';
import { findVariables } from '@/lib/variables';

interface Props {
  app: string;
  /** Nom affiché comme expéditeur dans l'aperçu. */
  sender: string;
  /** Les horaires de l'app. null : à toute heure. */
  hours: Hours | null;
  /** Absent quand on crée un message. */
  message?: Message;
  /** Événements qui ont déjà un message. */
  taken?: string[];
  canDelete?: boolean;
}

const EMPTY: Content = { title: '', body: '' };

const same = (draft: MessageInput, saved: MessageInput) =>
  Object.entries(draft).every(
    ([key, value]) => JSON.stringify(value) === JSON.stringify(saved[key as keyof MessageInput]),
  );

export function MessageEditor({ app, sender, hours, message, taken = [], canDelete }: Props) {
  const router = useRouter();
  const [event, setEvent] = useState(message?.event ?? '');
  const [email, setEmail] = useState(message?.email ?? EMPTY);
  const [push, setPush] = useState(message?.push ?? EMPTY);
  const [emailOn, setEmailOn] = useState(!message || message.email !== null);
  const [pushOn, setPushOn] = useState(Boolean(message?.push));
  const [anytime, setAnytime] = useState(message?.anytime ?? false);
  const [link, setLink] = useState(message?.link ?? '');
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  const contents = { email: emailOn ? email : null, push: pushOn ? push : null };
  const variables = findVariables(
    ...Object.values(contents).flatMap((c) => (c ? [c.title, c.body] : [])),
    link,
  );
  const draft: MessageInput = { anytime, link: link.trim() || null, ...contents };
  const dirty = !message || !same(draft, message);

  function save() {
    if (!message && taken.includes(event)) {
      setError(`L'événement ${event} a déjà un message.`);
      return;
    }
    startTransition(async () => {
      const result = await saveMessage(app, event, draft);
      setError(result.ok ? undefined : result.error);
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
            <fieldset>
              <legend>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={emailOn}
                    onChange={(e) => setEmailOn(e.target.checked)}
                  />
                  Envoyer un email
                </label>
              </legend>
              {emailOn && (
                <>
                  <Field
                    id="emailTitle"
                    label="Objet"
                    placeholder="Commande {{numero}} expédiée"
                    maxLength={200}
                    value={email.title}
                    onChange={(e) => setEmail({ ...email, title: e.target.value })}
                    required
                  />
                  <div className="field">
                    <label htmlFor="emailBody">Contenu HTML</label>
                    <textarea
                      id="emailBody"
                      rows={9}
                      spellCheck={false}
                      placeholder="<p>Bonjour {{prenom}},</p>"
                      value={email.body}
                      onChange={(e) => setEmail({ ...email, body: e.target.value })}
                      required
                    />
                  </div>
                </>
              )}
            </fieldset>
            <fieldset>
              <legend>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={pushOn}
                    onChange={(e) => setPushOn(e.target.checked)}
                  />
                  Envoyer un push
                </label>
              </legend>
              {pushOn && (
                <>
                  <Field
                    id="pushTitle"
                    label="Titre"
                    placeholder="Colis expédié"
                    maxLength={100}
                    value={push.title}
                    onChange={(e) => setPush({ ...push, title: e.target.value })}
                    required
                  />
                  <Field
                    id="pushBody"
                    label="Texte"
                    placeholder="La commande {{numero}} est en route."
                    maxLength={1000}
                    value={push.body}
                    onChange={(e) => setPush({ ...push, body: e.target.value })}
                    required
                  />
                </>
              )}
            </fieldset>
            <Field
              id="link"
              label="Page à ouvrir (facultatif)"
              hint="Quand la personne touche la notification. Une page de votre site, ou une adresse complète."
              placeholder="/commandes/{{numero}}"
              maxLength={1000}
              value={link}
              onChange={(e) => setLink(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
            {hours && (
              <Check
                id="anytime"
                label="Envoyer à toute heure"
                hint={`À cocher pour un message urgent, comme un code de connexion. Sinon, il part entre ${hours.from} et ${hours.to}.`}
                checked={anytime}
                onChange={(e) => setAnytime(e.target.checked)}
              />
            )}
            <FormError>{error}</FormError>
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
          <MessagePreview {...contents} link={link} sender={sender} values={values} />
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
              push={message.push !== null}
              data={Object.fromEntries(
                variables.map((name) => [name, values[name] || `{{${name}}}`]),
              )}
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
        </>
      )}
    </>
  );
}
