'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { appPath, messagePath, mutate, preview, type Result } from './api';
import { text } from './form-data';
import { readList } from './microsoft';
import type {
  Comparison,
  Hours,
  MessageInput,
  MessagesFile,
  PreviewInput,
  Provider,
  Style,
  TestReport,
} from './types';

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

export async function deleteApp(id: string): Promise<FormState> {
  const res = await mutate('DELETE', appPath(id));
  if (!res.ok) return { error: res.error };
  revalidatePath('/', 'layout');
  redirect('/');
}

/** Suspend ou reprend les envois. Rien n'est perdu : les messages attendent. */
export async function setPaused(id: string, paused: boolean): Promise<FormState> {
  const res = await mutate('POST', `${appPath(id)}/${paused ? 'pause' : 'resume'}`);
  if (!res.ok) return { error: res.error };
  revalidatePath('/', 'layout');
  return { saved: true };
}

/** Abandonne les messages en attente d'une app suspendue. */
export async function discardWaiting(id: string): Promise<FormState> {
  const res = await mutate('POST', `${appPath(id)}/discard`, undefined, 60_000);
  if (!res.ok) return { error: res.error };
  revalidatePath('/', 'layout');
  return { saved: true };
}

export type LimitState = FormState & { input?: string };

export async function saveLimit(id: string, form: FormData): Promise<LimitState> {
  const input = text(form, 'limit');
  const res = await mutate('PUT', `${appPath(id)}/limit`, { limit: input ? Number(input) : null });
  if (!res.ok) return { error: res.error, input };
  revalidatePath(appPath(id), 'layout');
  return { saved: true };
}

export type HoursState = FormState & { input?: Hours | null };

export async function saveHours(id: string, form: FormData): Promise<HoursState> {
  const input = form.has('always') ? null : { from: text(form, 'from'), to: text(form, 'to') };
  const res = await mutate('PUT', `${appPath(id)}/hours`, input ?? { from: null, to: null });
  if (!res.ok) return { error: res.error, input };
  revalidatePath(appPath(id), 'layout');
  return { saved: true };
}

/** Envoie tout de suite un message prévu plus tard. */
export async function sendNow(id: string, sendId: string): Promise<{ error?: string }> {
  const res = await mutate('POST', `${appPath(id)}/sends/${sendId}/now`);
  if (!res.ok) return { error: res.error };
  revalidatePath('/', 'layout');
  return {};
}

export interface ResendFilter {
  id?: string;
  period?: string;
  from?: string;
  to?: string;
  event?: string;
  channel?: string;
  search?: string;
}

/** Renvoie des échecs : un seul, ou tous ceux que montre le journal filtré. */
export async function resend(
  id: string,
  filter: ResendFilter,
): Promise<{ error?: string; count?: number }> {
  const res = await mutate<{ count: number }>('POST', `${appPath(id)}/resend`, filter, 60_000);
  if (!res.ok) return { error: res.error };
  revalidatePath('/', 'layout');
  return { count: res.data.count };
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

export async function saveMessage(
  id: string,
  event: string,
  message: MessageInput,
): Promise<Result<null>> {
  const res = await mutate('PUT', messagePath(id, event), message);
  if (res.ok) revalidatePath(appPath(id), 'layout');
  return res;
}

/** Le contenu d'une version passée, à reprendre dans l'éditeur. */
export async function readVersion(
  id: string,
  event: string,
  version: string,
): Promise<Result<MessageInput>> {
  const path = `${messagePath(id, event)}/versions/${encodeURIComponent(version)}`;
  return mutate<MessageInput>('GET', path);
}

/** Ce que l'import de ce fichier changerait. */
export async function compareMessages(
  id: string,
  file: MessagesFile,
): Promise<Result<Comparison>> {
  return mutate<Comparison>('POST', `${appPath(id)}/import/compare`, { file });
}

export async function importMessages(
  id: string,
  file: MessagesFile,
  choice: { events: string[]; style: boolean },
): Promise<Result<{ count: number }>> {
  const res = await mutate<{ count: number }>('POST', `${appPath(id)}/import`, {
    file,
    ...choice,
  });
  if (res.ok) revalidatePath(appPath(id), 'layout');
  return res;
}

export async function previewMessage(id: string, message: PreviewInput) {
  return preview(id, message);
}

/** logo : le fichier en base64, null pour le retirer, absent pour le garder. */
export async function saveStyle(
  id: string,
  style: Style & { logo?: string | null },
): Promise<Result<null>> {
  const res = await mutate('PUT', `${appPath(id)}/style`, style);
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
