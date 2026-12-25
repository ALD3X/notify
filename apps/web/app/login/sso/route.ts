import { redirect } from 'next/navigation';
import { keep, post } from '@/lib/session';
import { callbackUrl, SSO_COOKIE, SSO_SECONDS } from '@/lib/sso';

/** Envoie la personne s'identifier avec le compte de l'entreprise. */
export async function GET() {
  const res = await post('/sso/start', { redirectUri: await callbackUrl() });
  if (!res?.ok) redirect('/login?refus=down');
  const { url, flow } = await res.json();
  await keep(SSO_COOKIE, JSON.stringify(flow), SSO_SECONDS);
  redirect(url);
}
