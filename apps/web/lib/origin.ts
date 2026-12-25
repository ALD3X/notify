import 'server-only';
import { headers } from 'next/headers';

/** L'adresse du dashboard, telle que la voit le navigateur : un proxy peut être devant. */
export async function origin() {
  const sent = await headers();
  const host = sent.get('x-forwarded-host') ?? sent.get('host');
  const protocol = sent.get('x-forwarded-proto')?.split(',')[0] ?? 'http'; // http en local
  return `${protocol}://${host}`;
}
