'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { appPath, mutate } from './api-call';
import { text } from './form-data';
import { readSender, type Sender } from './sender-actions';

// React vide le formulaire après l'envoi. En cas d'erreur, input rend la saisie.
export type FormState = { error?: string; saved?: boolean };

/** Une clé qui vient d'être créée : c'est la seule fois où elle est lisible. */
export type NewKeyState = { error?: string; key?: string };
export type NewAppState = NewKeyState & { app?: string; input?: Sender & { id: string } };

export async function createApp(
  _previous: NewAppState,
  form: FormData,
): Promise<NewAppState> {
  const input = { id: text(form, 'id'), ...readSender(form) };
  const res = await mutate<{ key: string }>('POST', '/apps', input);
  if (!res.ok) return { error: res.error, input };
  revalidatePath('/', 'layout'); // la nouvelle app apparaît dans la navigation
  return { key: res.data.key, app: input.id };
}

export async function deleteApp(id: string): Promise<FormState> {
  const res = await mutate('DELETE', appPath(id));
  if (!res.ok) return { error: res.error };
  revalidatePath('/', 'layout');
  redirect('/');
}

export async function createKey(id: string, form: FormData): Promise<NewKeyState> {
  const res = await mutate<{ key: string }>('POST', `${appPath(id)}/keys`, {
    name: text(form, 'name'),
  });
  if (!res.ok) return { error: res.error };
  revalidatePath(appPath(id), 'layout');
  return { key: res.data.key };
}

export async function revokeKey(id: string, keyId: string): Promise<FormState> {
  const res = await mutate('DELETE', `${appPath(id)}/keys/${keyId}`);
  if (!res.ok) return { error: res.error };
  revalidatePath(appPath(id), 'layout');
  return { saved: true };
}
