'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { AlertRuleInput } from '@/lib/types';
import { mutate } from './api-call';
import { text } from './form-data';

export type FormState = { error?: string; saved?: boolean };

// Le nombre d'alertes en attente s'affiche dans la navigation, sur toutes les pages.
export const refresh = () => revalidatePath('/', 'layout');

export async function changeAlert(
  id: string,
  action: 'acknowledge' | 'resolve',
): Promise<FormState> {
  const res = await mutate('POST', `/alerts/${encodeURIComponent(id)}/${action}`);
  if (!res.ok) return { error: res.error };
  refresh();
  return { saved: true };
}

/** Sans id, crée la règle. */
export async function saveRule(
  id: string | undefined,
  rule: AlertRuleInput,
): Promise<FormState> {
  const res = id
    ? await mutate('PUT', `/alerting/rules/${id}`, rule)
    : await mutate('POST', '/alerting/rules', rule);
  if (!res.ok) return { error: res.error };
  refresh();
  if (!id) redirect('/alerts/rules');
  return { saved: true };
}

export async function deleteRule(id: string): Promise<FormState> {
  const res = await mutate('DELETE', `/alerting/rules/${id}`);
  if (!res.ok) return { error: res.error };
  refresh();
  redirect('/alerts/rules');
}

export async function saveSettings(
  _previous: FormState,
  form: FormData,
): Promise<FormState & { input?: Record<string, string> }> {
  const input = {
    senderName: text(form, 'senderName'),
    senderEmail: text(form, 'senderEmail'),
    dashboardUrl: text(form, 'dashboardUrl'),
  };
  const res = await mutate('PUT', '/alerting/settings', input);
  if (!res.ok) return { error: res.error, input };
  refresh();
  return { saved: true };
}

export async function sendTestEmail(): Promise<FormState> {
  const res = await mutate('POST', '/alerting/settings/test', undefined, 20_000);
  return res.ok ? { saved: true } : { error: res.error };
}
