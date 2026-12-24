import { notFound } from 'next/navigation';
import { DeleteMessage } from '@/components/delete-message';
import { MessageEditor } from '@/components/message-editor';
import { MessagePreview } from '@/components/message-preview';
import { Panel } from '@/components/page';
import { getApp } from '@/lib/api';

export default async function MessagePage({
  params,
}: PageProps<'/apps/[id]/messages/[event]'>) {
  const { id, event } = await params;
  const app = await getApp(id);
  const message = app.messages.find((m) => m.event === decodeURIComponent(event));
  if (!message) notFound();
  const sender = app.senderName || app.senderEmail;
  const { rights } = app;
  if (!rights.write) {
    return (
      <Panel
        title={message.event}
        aside={rights.delete && <DeleteMessage app={id} event={message.event} />}
      >
        <MessagePreview {...message} sender={sender} values={{}} />
      </Panel>
    );
  }
  return (
    <MessageEditor
      app={id}
      sender={sender}
      hours={app.hours}
      message={message}
      canDelete={rights.delete}
    />
  );
}
