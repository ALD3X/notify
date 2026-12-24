import { getMessagesFile } from '@/lib/api';

/** Le fichier à importer dans l'autre environnement. */
export async function GET(_: Request, { params }: RouteContext<'/apps/[id]/copy-messages/file'>) {
  const { id } = await params;
  const file = await getMessagesFile(id);
  return new Response(JSON.stringify(file, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${encodeURIComponent(id)}-messages.json"`,
    },
  });
}
