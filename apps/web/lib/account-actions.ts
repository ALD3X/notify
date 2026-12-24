'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { mutate, type Result } from './api';
import { text } from './form-data';
import type { RoleInput } from './types';

const userPath = (email: string) => `/users/${encodeURIComponent(email)}`;

/** Les droits changent ce que montrent toutes les pages, navigation comprise. */
const refresh = () => revalidatePath('/', 'layout');

export interface NewLink {
  email: string;
  /** À transmettre à la personne. Il n'est lisible qu'une fois. */
  url: string;
  expiresAt: string;
}

/**
 * Le jeton suit un # : le navigateur ne l'envoie à aucun serveur, il ne finit donc pas
 * dans des logs d'accès.
 */
async function newLink(
  email: string,
  { token, expiresAt }: { token: string; expiresAt: string },
): Promise<NewLink> {
  const sent = await headers();
  const host = sent.get('x-forwarded-host') ?? sent.get('host');
  const protocol = sent.get('x-forwarded-proto')?.split(',')[0] ?? 'http';
  return { email, url: `${protocol}://${host}/invitation#${token}`, expiresAt };
}

export interface InviteState {
  error?: string;
  link?: NewLink;
  /** La saisie à remettre après une erreur. */
  email?: string;
}

export async function invite(
  roles: string[],
  _previous: InviteState,
  form: FormData,
): Promise<InviteState> {
  const email = text(form, 'email');
  const res = await mutate<{ token: string; expiresAt: string }>('POST', '/users', {
    email,
    roles,
  });
  if (!res.ok) return { error: res.error, email };
  refresh();
  return { link: await newLink(email, res.data) };
}

export async function resetPassword(email: string): Promise<InviteState> {
  const res = await mutate<{ token: string; expiresAt: string }>(
    'POST',
    `${userPath(email)}/reset`,
  );
  if (!res.ok) return { error: res.error };
  refresh();
  return { link: await newLink(email, res.data) };
}

export async function saveRoles(email: string, roles: string[]): Promise<Result<null>> {
  const res = await mutate('PUT', `${userPath(email)}/roles`, { roles });
  if (res.ok) refresh();
  return res;
}

export async function removeUser(email: string): Promise<{ error?: string }> {
  const res = await mutate('DELETE', userPath(email));
  if (!res.ok) return { error: res.error };
  refresh();
  redirect('/admin/users');
}

/** Sans id, crée le rôle. */
export async function saveRole(
  id: string | undefined,
  role: RoleInput,
): Promise<{ error?: string; saved?: boolean }> {
  const res = id
    ? await mutate('PUT', `/roles/${id}`, role)
    : await mutate('POST', '/roles', role);
  if (!res.ok) return { error: res.error };
  refresh();
  if (!id) redirect('/admin/roles');
  return { saved: true };
}

export async function deleteRole(id: string): Promise<{ error?: string }> {
  const res = await mutate('DELETE', `/roles/${id}`);
  if (!res.ok) return { error: res.error };
  refresh();
  redirect('/admin/roles');
}

export async function changePassword(
  _previous: { error?: string; saved?: boolean },
  form: FormData,
): Promise<{ error?: string; saved?: boolean }> {
  const res = await mutate('PUT', '/account/password', {
    current: form.get('current'),
    password: form.get('password'),
  });
  return res.ok ? { saved: true } : { error: res.error };
}
