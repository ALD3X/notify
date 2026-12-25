'use server';

import { revalidatePath } from 'next/cache';
import { renderSVG } from 'uqr';
import { mutate, type Result } from './api';
import type { TwoFactorPolicy } from './types';

const PATH = '/account/two-factor';

export interface Enrollment {
  /** À recopier, si la personne ne peut pas scanner. */
  secret: string;
  /** Le QR code, en image. */
  image: string;
}

/** current : son mot de passe, sauf juste après une connexion. */
export async function startTwoFactor(current?: string): Promise<Result<Enrollment>> {
  const res = await mutate<{ secret: string; uri: string }>('POST', `${PATH}/start`, { current });
  if (!res.ok) return res;
  const { secret, uri } = res.data;
  const svg = renderSVG(uri, { border: 2 });
  return { ok: true, data: { secret, image: `data:image/svg+xml,${encodeURIComponent(svg)}` } };
}

/** Renvoie les codes de secours. La page reste en place : ils ne se montrent qu'une fois. */
export const confirmTwoFactor = async (code: string) =>
  mutate<{ codes: string[] }>('POST', `${PATH}/confirm`, { code });

export const renewCodes = async (code: string) =>
  mutate<{ codes: string[] }>('POST', `${PATH}/codes`, { code });

export async function removeTwoFactor(code: string): Promise<Result<null>> {
  const res = await mutate('POST', `${PATH}/remove`, { code });
  if (res.ok) revalidatePath('/', 'layout');
  return res;
}

export async function saveTwoFactorPolicy(policy: TwoFactorPolicy): Promise<Result<null>> {
  const res = await mutate('PUT', '/two-factor', { policy });
  if (res.ok) revalidatePath('/', 'layout');
  return res;
}
