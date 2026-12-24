import { notFound } from 'next/navigation';
import { MessageEditor } from '@/components/message-editor';
import { getApp } from '@/lib/api';

export default async function NewMessagePage({
  params,
}: PageProps<'/apps/[id]/new-message'>) {
  const app = await getApp((await params).id);
  if (!app.rights.write) notFound();
  return (
    <MessageEditor
      app={app.id}
      sender={app.senderName || app.senderEmail}
      hours={app.hours}
      canUnsubscribe={app.canUnsubscribe}
      taken={app.messages.map((m) => m.event)}
    />
  );
}
