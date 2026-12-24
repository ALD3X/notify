'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { mutate, type Result } from './api';
import type { Content, TestReport } from './types';

const appPath = (id: string) => `/apps/${encodeURIComponent(id)}`;
const messagePath = (id: string, event: string) =>
  `${appPath(id)}/messages/${encodeURIComponent(event)}`;
const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim();

interface Sender {
  senderName: string;
  senderEmail: string;
}

const readSender = (form: FormData): Sender => ({
  senderName: text(form, 'senderName'),
  senderEmail: text(form, 'senderEmail'),
});

// React vide le formulaire après l'envoi. En cas d'erreur, input rend la saisie.
export type FormState = { error?: string; saved?: boolean };
export type SenderState = FormState & { input?: Sender };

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

export async function updateSender(
  id: string,
  _previous: SenderState,
  form: FormData,
): Promise<SenderState> {
  const input = readSender(form);
  const res = await mutate('PATCH', appPath(id), input);
  if (!res.ok) return { error: res.error, input };
  revalidatePath(appPath(id), 'layout');
  return { saved: true };
}

export async function deleteApp(id: string): Promise<FormState> {
  const res = await mutate('DELETE', appPath(id));
  if (!res.ok) return { error: res.error };
  revalidatePath('/', 'layout');
  redirect('/');
}

export async function createKey(
  id: string,
  _previous: NewKeyState,
  form: FormData,
): Promise<NewKeyState> {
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

/** confirm : la clé vient d'un autre projet Firebase, il faut confirmer le changement. */
export type FirebaseKeyState = FormState & { confirm?: string; message?: string };

export async function saveFirebaseKey(
  id: string,
  json: string,
  replaceProject: boolean,
): Promise<FirebaseKeyState> {
  const res = await mutate<{ verified: boolean }>('PUT', `${appPath(id)}/firebase`, {
    json,
    replaceProject,
  });
  if (!res.ok) return res.status === 409 ? { confirm: res.error } : { error: res.error };
  revalidatePath('/', 'layout'); // la vue d'ensemble affiche aussi le projet
  return {
    saved: true,
    message: res.data.verified
      ? 'Clé vérifiée et enregistrée. Elle sert dès le prochain push.'
      : "Clé enregistrée, mais Google n'a pas pu être joint pour la vérifier.",
  };
}

export async function removeFirebaseKey(id: string): Promise<FirebaseKeyState> {
  const res = await mutate('DELETE', `${appPath(id)}/firebase`);
  if (!res.ok) return { error: res.error };
  revalidatePath('/', 'layout');
  return { saved: true, message: 'Clé retirée.' };
}

export async function saveMessage(
  id: string,
  event: string,
  contents: { email: Content | null; push: Content | null },
): Promise<Result<null>> {
  const res = await mutate('PUT', messagePath(id, event), contents);
  if (res.ok) revalidatePath(appPath(id), 'layout');
  return res;
}

export async function deleteMessage(id: string, event: string): Promise<FormState> {
  const res = await mutate('DELETE', messagePath(id, event));
  if (!res.ok) return { error: res.error };
  revalidatePath(appPath(id), 'layout');
  redirect(`${appPath(id)}/messages`);
}

export async function sendTest(
  id: string,
  event: string,
  input: { email?: string; userId?: string; data: Record<string, string> },
): Promise<Result<TestReport>> {
  return mutate<TestReport>('POST', `${messagePath(id, event)}/test`, input);
}
