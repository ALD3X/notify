import { notFound } from 'next/navigation';
import { getApp } from '@/lib/api';
import { StyleEditor } from './style-editor';

export default async function StylePage({ params }: PageProps<'/apps/[id]/settings/style'>) {
  const app = await getApp((await params).id);
  if (!app.rights.write) notFound();
  return <StyleEditor app={app.id} sender={app.senderName || app.senderEmail} style={app.style} />;
}
