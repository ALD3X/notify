'use server';

import { redirect } from 'next/navigation';
import type { RoleInput } from '@/lib/types';
import { refresh } from './account-actions';
import { mutate } from './api-call';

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
