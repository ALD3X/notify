'use server';

import { type FormState } from './alert-actions';
import { refresh } from './refresh';
import { mutate } from './api-call';
import { text } from './form-data';

export async function addChannel(_previous: FormState, form: FormData): Promise<FormState> {
  const res = await mutate('POST', '/alerting/channels', {
    name: text(form, 'name'),
    kind: text(form, 'kind'),
    url: text(form, 'url'),
  });
  if (!res.ok) return { error: res.error };
  refresh();
  return { saved: true };
}

export async function testChannel(id: string): Promise<FormState> {
  const res = await mutate('POST', `/alerting/channels/${id}/test`);
  return res.ok ? { saved: true } : { error: res.error };
}

export async function removeChannel(id: string): Promise<FormState> {
  const res = await mutate('DELETE', `/alerting/channels/${id}`);
  if (!res.ok) return { error: res.error };
  refresh();
  return { saved: true };
}
