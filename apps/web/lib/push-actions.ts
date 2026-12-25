'use server';

import { revalidatePath } from 'next/cache';
import { appPath, mutate, type Result } from './api-call';

const firebasePath = (id: string) => `${appPath(id)}/firebase`;

/** Le contenu du fichier .json, ou l'app dont il faut reprendre le projet. */
export type KeySource = { json: string } | { from: string };

/** Erreur 409 : le projet change alors que des appareils en dépendent, il faut confirmer. */
export async function saveFirebaseKey(
  id: string,
  source: KeySource,
  replaceProject: boolean,
): Promise<Result<{ verified: boolean }>> {
  const res = await mutate<{ verified: boolean }>('PUT', firebasePath(id), {
    ...source,
    replaceProject,
  });
  if (res.ok) revalidatePath('/', 'layout'); // la vue d'ensemble affiche aussi le projet
  return res;
}

export async function removeFirebaseKey(id: string): Promise<Result<null>> {
  const res = await mutate('DELETE', firebasePath(id));
  if (res.ok) revalidatePath('/', 'layout');
  return res;
}

export interface Devices {
  web: boolean;
  /** Package Android. */
  android?: string;
  /** Bundle ID. */
  ios?: string;
}

export async function registerDevices(id: string, devices: Devices): Promise<Result<null>> {
  // Google met plusieurs secondes à enregistrer chaque app.
  const res = await mutate('PUT', `${firebasePath(id)}/apps`, devices, 55_000);
  if (res.ok) revalidatePath(appPath(id), 'layout');
  return res;
}

export async function saveWebPushKey(id: string, key: string): Promise<Result<null>> {
  const res = await mutate('PUT', `${firebasePath(id)}/web-push-key`, { key });
  if (res.ok) revalidatePath(appPath(id), 'layout');
  return res;
}

/** fid : l'identifiant que Firebase vient de donner à ce navigateur. */
export async function sendTestPush(id: string, fid: string): Promise<Result<null>> {
  return mutate('POST', `${firebasePath(id)}/test`, { fid }, 30_000);
}
