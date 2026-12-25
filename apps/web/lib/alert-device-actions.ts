'use server';

import { revalidatePath } from 'next/cache';
import type { FormState } from './alert-actions';
import { mutate, type Result } from './api-call';

export interface NewDevice {
  name: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export async function addDevice(device: NewDevice): Promise<Result<{ id: string }>> {
  const res = await mutate<{ id: string }>('POST', '/account/devices', device);
  if (res.ok) revalidatePath('/account');
  return res;
}

export async function removeDevice(id: string): Promise<FormState> {
  const res = await mutate('DELETE', `/account/devices/${id}`);
  if (!res.ok) return { error: res.error };
  revalidatePath('/account');
  return { saved: true };
}
