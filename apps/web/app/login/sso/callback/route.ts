import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { mutate } from '@/lib/api-call';
import { openSession, post } from '@/lib/session';
import { callbackUrl, SSO_COOKIE } from '@/lib/sso';

/** La personne revient du fournisseur. L'API vérifie que c'est bien elle qui était partie. */
export async function GET(request: Request) {
  const jar = await cookies();
  const flow = jar.get(SSO_COOKIE)?.value;
  jar.delete(SSO_COOKIE); // il ne sert qu'une fois
  if (!flow) redirect('/login?refus=failed');
  const callback = (await callbackUrl()) + new URL(request.url).search;
  const { trial, ...sent } = JSON.parse(flow);
  if (trial) return finishTrial(callback, sent);
  const res = await post('/sso/finish', { callback, flow: sent });
  if (res?.ok) return openSession(res);
  const { code } = (await res?.json().catch(() => null)) ?? {};
  redirect(`/login?refus=${encodeURIComponent(code ?? 'down')}`);
}

/** Un administrateur essayait la connexion : il retourne à l'assistant, qui dit ce qu'il en est. */
async function finishTrial(callback: string, flow: object): Promise<never> {
  const res = await mutate<{ mine: boolean }>('POST', '/sso/trial/finish', { callback, flow }, 40_000);
  const outcome = res.ok ? (res.data.mine ? 'ok' : 'other_account') : (res.code ?? 'down');
  redirect(`/admin/sso?essai=${encodeURIComponent(outcome)}`);
}
