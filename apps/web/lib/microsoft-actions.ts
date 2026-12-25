'use server';

import { revalidatePath } from 'next/cache';
import { mutate, type Result } from './api-call';
import type { RegistrationInput } from './types';

/** L'inscription change la page de chaque app : elles proposent ou non Microsoft 365. */
const refresh = () => revalidatePath('/', 'layout');

export async function saveRegistration(input: RegistrationInput): Promise<Result<null>> {
  const res = await mutate('PUT', '/microsoft', input, 40_000);
  if (res.ok) refresh();
  return res;
}

export async function removeRegistration(): Promise<Result<null>> {
  const res = await mutate('DELETE', '/microsoft');
  if (res.ok) refresh();
  return res;
}

/** Un vrai email, depuis cette boîte vers la personne connectée. */
export async function sendTestMail(from: string): Promise<Result<null>> {
  const res = await mutate('POST', '/microsoft/test', { from }, 50_000);
  if (res.ok) refresh();
  return res;
}
