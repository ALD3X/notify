import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { type Draft, same, toDraft, toMessage } from '@/components/message-draft';
import { saveMessage } from '@/lib/message-actions';
import type { Message, MessageInput } from '@/lib/types';
import { usePreview } from '@/lib/use-preview';
import { findVariables } from '@/lib/variables';

interface Options {
  app: string;
  message?: Message;
  /** Événements qui ont déjà un message. */
  taken: string[];
}

/** Ce que contient l'éditeur, son aperçu, et son enregistrement. */
export function useMessageForm({ app, message, taken }: Options) {
  const router = useRouter();
  const [event, setEvent] = useState(message?.event ?? '');
  const [form, setForm] = useState(() => toDraft(message));
  const [values, setValues] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<{ error: string; link?: string }>();
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  const change = (part: Partial<Draft>) => setForm({ ...form, ...part });
  const draft = toMessage(form);
  const dirty = !message || !same(draft, message);
  const variables = findVariables(
    ...[draft.email, draft.push, draft.inbox].flatMap((c) => (c ? [c.title, c.body] : [])),
    draft.email?.button ?? '',
    draft.group?.title.replace(/\{\{\s*nombre\s*\}\}/g, '') ?? '', // compté par le service
    form.link,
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

  /** Reprend le contenu d'une ancienne version. */
  function load(content: MessageInput) {
    setForm(toDraft(content));
    setFailure(undefined);
  }

  return {
    ...{ event, setEvent, form, change, values, setValues, variables, data, preview, previewError },
    ...{ failure, dirty, pending, done: saved && !dirty, save, load },
  };
}
