import { notFound } from 'next/navigation';
import { MessageEditor } from '@/components/message-editor';
import { getApp } from '@/lib/api';

export default async function MessagePage({
  params,
}: PageProps<'/apps/[id]/messages/[event]'>) {
  const { id, event } = await params;
  const app = await getApp(id);
  const message = app.messages.find((m) => m.event === decodeURIComponent(event));
  if (!message) notFound();
  return (
    <MessageEditor
      app={id}
      sender={app.senderName || app.senderEmail}
      message={message}
    />
  );
}
