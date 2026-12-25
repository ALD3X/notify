'use client';

import { DeleteMessage } from '@/components/delete-message';
import { EventField } from '@/components/event-field';
import { FailureMessage } from '@/components/failure-message';
import { FormError, keepValues } from '@/components/form';
import { MessageChannels } from '@/components/message-channels';
import { MessageExtras } from '@/components/message-extras';
import { MessageOptions } from '@/components/message-options';
import { MessagePreview } from '@/components/message-preview';
import type { PastVersion } from '@/components/message-versions';
import { Panel } from '@/components/page';
import { SampleValues } from '@/components/sample-values';
import { useMessageForm } from '@/components/use-message-form';
import type { Hours, Message } from '@/lib/types';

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
  const editor = useMessageForm({ app, message, taken });
  const { event, form, change, variables, values, failure, dirty } = editor;

  return (
    <>
      <div className="editor">
        <Panel title={message ? message.event : 'Nouveau message'}>
          <form action={editor.save} onReset={keepValues} className="form">
            {!message && <EventField value={event} onChange={editor.setEvent} />}
            <MessageChannels form={form} onChange={change} />
            <MessageOptions
              form={form}
              onChange={change}
              hours={hours}
              canUnsubscribe={canUnsubscribe}
            />
            <FailureMessage failure={failure} />
            <div className="submit">
              <button type="submit" disabled={editor.pending || !dirty}>
                Enregistrer
              </button>
              <span role="status">{editor.done && 'Enregistré.'}</span>
              {message && canDelete && <DeleteMessage app={app} event={message.event} />}
            </div>
          </form>
        </Panel>

        <Panel title="Aperçu">
          {editor.preview && <MessagePreview {...editor.preview} sender={sender} />}
          <FormError>{editor.previewError}</FormError>
          <SampleValues variables={variables} values={values} onChange={editor.setValues} />
        </Panel>
      </div>

      {message && (
        <MessageExtras
          app={app}
          message={message}
          versions={versions}
          variables={variables}
          data={editor.data}
          dirty={dirty}
          onLoad={editor.load}
        />
      )}
    </>
  );
}
