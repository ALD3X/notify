'use server';

import { revalidatePath } from 'next/cache';
import type { Hours } from '@/lib/types';
import { appPath, mutate } from './api-call';
import type { FormState } from './app-actions';
import { text } from './form-data';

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
