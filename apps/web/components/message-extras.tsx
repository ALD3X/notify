import { CopyBlock } from '@/components/copy-block';
import { MessageTest } from '@/components/message-test';
import { MessageVersions, type PastVersion } from '@/components/message-versions';
import { Panel } from '@/components/page';
import { notifySnippet } from '@/lib/snippet';
import type { Message, MessageInput } from '@/lib/types';

interface Props {
  app: string;
  message: Message;
  versions: PastVersion[];
  variables: string[];
  data: Record<string, string>;
  dirty: boolean;
  onLoad: (content: MessageInput) => void;
}

/** Pour un message qui existe : l'essayer, l'appeler, revenir en arrière. */
export function MessageExtras({ app, message, versions, variables, data, dirty, onLoad }: Props) {
  const { event } = message;
  return (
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
            onLoad={onLoad}
          />
        </Panel>
      )}
    </>
  );
}
