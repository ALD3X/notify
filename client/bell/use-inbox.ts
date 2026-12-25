'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Item } from './line';

export interface Inbox {
  /** 100 au plus. */
  unread: number;
  items: Item[];
  /** À donner à before, pour lire la suite. */
  next: string | null;
}

/** Lit la cloche, la tient à jour, et note ce qui vient d'être montré. */
export function useInbox(url: string, every: number) {
  const [inbox, setInbox] = useState<Inbox>({ unread: 0, items: [], next: null });
  const [open, setOpen] = useState(false);

  /** null en cas de panne : la cloche garde alors ce qu'elle affichait. */
  const load = useCallback(
    async (before?: string): Promise<Inbox | null> => {
      const query = before ? `?before=${encodeURIComponent(before)}` : '';
      const res = await fetch(url + query, { cache: 'no-store' }).catch(() => null);
      return res?.ok ? res.json() : null;
    },
    [url],
  );

  /** Ce qui s'affiche est lu. Il reste mis en avant jusqu'à la fermeture. */
  async function show(items: Item[]) {
    const ids = items.filter(({ read }) => !read).map(({ id }) => id);
    if (!ids.length) return;
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    }).catch(() => null);
  }

  async function toggle() {
    setOpen(!open);
    if (open) return;
    const fresh = (await load()) ?? inbox;
    setInbox(fresh);
    await show(fresh.items);
  }

  async function more() {
    const page = await load(inbox.next!);
    if (!page) return;
    setInbox({ ...page, items: [...inbox.items, ...page.items] });
    await show(page.items);
  }

  // Fermée, elle se met à jour. Ouverte, la liste ne bouge pas pendant qu'on la lit.
  useEffect(() => {
    if (open) return;
    let outdated = false;
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return;
      const fresh = await load();
      if (fresh && !outdated) setInbox(fresh);
    };
    refresh();
    const timer = setInterval(refresh, every * 1_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      outdated = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [open, load, every]);

  return { inbox, open, setOpen, toggle, more };
}
