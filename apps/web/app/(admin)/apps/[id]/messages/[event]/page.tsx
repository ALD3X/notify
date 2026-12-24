import { notFound } from 'next/navigation';
import { DeleteMessage } from '@/components/delete-message';
import { MessageEditor } from '@/components/message-editor';
import { MessagePreview } from '@/components/message-preview';
import { Panel } from '@/components/page';
import { getApp, getVersions, preview } from '@/lib/api';
import { formatMoment } from '@/lib/format';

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
    const { email, push, link } = message;
    const shown = await preview(id, { email, push, link, data: {} });
    return (
      <Panel
        title={message.event}
        aside={rights.delete && <DeleteMessage app={id} event={message.event} />}
      >
        {shown.ok ? <MessagePreview {...shown.data} sender={sender} /> : <p>{shown.error}</p>}
      </Panel>
    );
  }
  const versions = await getVersions(id, message.event);
  return (
    <MessageEditor
      app={id}
      sender={sender}
      hours={app.hours}
      message={message}
      versions={versions.map(({ savedAt, savedBy, ...version }) => ({
        ...version,
        when: formatMoment(savedAt, app.timezone),
        by: savedBy,
      }))}
      canDelete={rights.delete}
    />
  );
}
