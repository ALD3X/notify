import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { openSession, post } from '@/lib/session';
import { callbackUrl, SSO_COOKIE } from '@/lib/sso';

/** La personne revient du fournisseur. L'API vérifie que c'est bien elle qui était partie. */
export async function GET(request: Request) {
  const jar = await cookies();
  const flow = jar.get(SSO_COOKIE)?.value;
  jar.delete(SSO_COOKIE); // il ne sert qu'une fois
  if (!flow) redirect('/login?refus=failed');
  const callback = (await callbackUrl()) + new URL(request.url).search;
  const res = await post('/sso/finish', { callback, flow: JSON.parse(flow) });
  if (res?.ok) return openSession(res);
  const { code } = (await res?.json().catch(() => null)) ?? {};
  redirect(`/login?refus=${encodeURIComponent(code ?? 'down')}`);
}
