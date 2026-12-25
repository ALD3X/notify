'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { mutate, type Result } from './api-call';
import { keep } from './session';
import { callbackUrl, SSO_COOKIE, SSO_SECONDS } from './sso';
import type { SsoGroup, SsoInput } from './types';

/** Le nom de ce compte apparaît sur plusieurs pages. */
async function change(...call: Parameters<typeof mutate>): Promise<Result<null>> {
  const res = await mutate(...call);
  if (res.ok) revalidatePath('/', 'layout');
  return res;
}

export const saveSso = async (input: SsoInput) => change('PUT', '/sso', input, 40_000);
export const discardSso = async () => change('DELETE', '/sso/draft');
export const requireSso = async (required: boolean) => change('PUT', '/sso/required', { required });
export const saveSsoGroups = async (groups: SsoGroup[]) => change('PUT', '/sso/groups', { groups });
export const removeSso = async () => change('DELETE', '/sso');

/** Envoie l'administrateur chez le fournisseur. Il revient par la même adresse que tout le monde. */
export async function startTrial(): Promise<Result<null>> {
  const body = { redirectUri: await callbackUrl() };
  const res = await mutate<{ url: string; flow: object }>('POST', '/sso/trial/start', body, 20_000);
  if (!res.ok) return res;
  await keep(SSO_COOKIE, JSON.stringify({ ...res.data.flow, trial: true }), SSO_SECONDS);
  redirect(res.data.url);
}
