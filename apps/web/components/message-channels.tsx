import { EmailFields } from '@/components/email-fields';
import type { Draft } from '@/components/message-draft';
import { Channel, ShortFields } from '@/components/message-fields';

interface Props {
  form: Draft;
  onChange: (part: Partial<Draft>) => void;
}

/** Les canaux d'un message, et ce que chacun envoie. */
export function MessageChannels({ form, onChange }: Props) {
  const { email, push, inbox } = form;
  return (
    <>
      <Channel
        name="Envoyer un email"
        on={form.emailOn}
        onToggle={(emailOn) => onChange({ emailOn })}
      >
        <EmailFields email={email} onChange={(email) => onChange({ email })} />
      </Channel>
      <Channel
        name="Envoyer un push"
        on={form.pushOn}
        onToggle={(pushOn) => onChange({ pushOn })}
      >
        <ShortFields id="push" content={push} onChange={(push) => onChange({ push })} />
      </Channel>
      <Channel
        name="Afficher dans la cloche de l'app"
        on={form.inboxOn}
        // Le plus souvent, c'est le même texte que le push.
        onToggle={(inboxOn) =>
          onChange({ inboxOn, inbox: form.pushOn && !inbox.title ? push : inbox })
        }
      >
        <ShortFields id="inbox" content={inbox} onChange={(inbox) => onChange({ inbox })} />
      </Channel>
    </>
  );
}
