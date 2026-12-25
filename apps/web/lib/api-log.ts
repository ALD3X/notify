import { notFound } from 'next/navigation';
import type { Send, Stats } from '@/lib/types';
import { call, readError, type Result } from './api-call';
import { type Period, withQuery } from './period';

/** Comme get, mais une période refusée donne un message à afficher. */
async function getForPeriod<T>(path: string): Promise<Result<T>> {
  const res = await call('GET', path);
  if (res?.status === 403) notFound();
  if (res?.status === 400) return { ok: false, error: readError(await res.json()) };
  if (!res?.ok) throw new Error(`L'API a répondu ${res?.status ?? 'trop tard'}`);
  return { ok: true, data: await res.json() };
}

export const getStats = (period: Period, app?: string) =>
  getForPeriod<Stats>(withQuery('/stats', { ...period, app }));

export interface LogFilters {
  app?: string;
  event?: string;
  channel?: string;
  state?: string;
  search?: string;
  before?: string;
}

export const getLog = (period: Period, filters: LogFilters) =>
  getForPeriod<{
    rows: Send[];
    next: string | null;
    period: Stats['period'];
    timezone: string;
  }>(
    withQuery('/notifications', { ...period, ...filters }),
  );
