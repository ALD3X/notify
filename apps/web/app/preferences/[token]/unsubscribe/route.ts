import { redirect } from 'next/navigation';
import { unsubscribe } from '@/lib/public-api';

type Context = RouteContext<'/preferences/[token]/unsubscribe'>;

/** Le bouton « Se désinscrire » des messageries (RFC 8058). */
export async function POST(_: Request, { params }: Context) {
  const status = await unsubscribe((await params).token);
  return new Response(null, { status });
}

/** Celles qui ouvrent l'adresse au lieu de l'appeler montrent la page. Rien n'est refusé. */
export async function GET(_: Request, { params }: Context) {
  redirect(`/preferences/${encodeURIComponent((await params).token)}`);
}
