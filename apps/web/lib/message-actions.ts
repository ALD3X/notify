'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type {
  Comparison,
  MessageInput,
  MessagesFile,
  PreviewInput,
  Style,
  TestReport,
} from '@/lib/types';
import { preview } from './api';
import { appPath, messagePath, mutate, type Result } from './api-call';
import type { FormState } from './app-actions';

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
