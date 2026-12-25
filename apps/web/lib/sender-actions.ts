'use server';

import { revalidatePath } from 'next/cache';
import type { Provider } from '@/lib/types';
import { appPath, mutate } from './api-call';
import type { FormState } from './app-actions';
import { text } from './form-data';
import { readList } from './microsoft';

export interface Sender {
  senderName: string;
  senderEmail: string;
}

export const readSender = (form: FormData): Sender => ({
  senderName: text(form, 'senderName'),
  senderEmail: text(form, 'senderEmail'),
});

export type SenderState = FormState & { input?: Sender };

export async function updateSender(
  id: string,
  provider: Provider,
  form: FormData,
): Promise<SenderState> {
  const input = readSender(form);
  const res = await mutate('PATCH', appPath(id), { ...input, provider });
  if (!res.ok) return { error: res.error, input };
  revalidatePath(appPath(id), 'layout');
  return { saved: true };
}

/** Les adresses depuis lesquelles l'app peut écrire par Microsoft 365. */
export async function saveSenders(id: string, form: FormData): Promise<FormState> {
  const res = await mutate('PUT', `${appPath(id)}/senders`, {
    senders: readList(text(form, 'senders')),
  });
  if (!res.ok) return { error: res.error };
  revalidatePath('/', 'layout');
  return { saved: true };
}
