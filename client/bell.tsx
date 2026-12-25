'use client';

// À copier dans une app React, avec sa route (voir le README). Le navigateur n'appelle que ton
// app : elle seule sait qui est connecté, et a la clé du service. Les couleurs se changent en
// bas du fichier.

import { useCallback, useEffect, useId, useRef, useState } from 'react';

interface Item {
  id: string;
  title: string;
  body: string;
  /** La page à ouvrir. */
  link: string | null;
  at: string;
  read: boolean;
}

interface Inbox {
  /** 100 au plus. */
  unread: number;
  items: Item[];
  /** À donner à before, pour lire la suite. */
  next: string | null;
}

interface Props {
  /** La route de l'app qui lit la cloche. */
  url?: string;
  /** Secondes entre deux lectures, tant que la page est visible. */
  every?: number;
}

/** Les messages reçus dans l'app, et le nombre de ceux qui n'ont pas été lus. */
export function Bell({ url = '/api/inbox', every = 60 }: Props) {
  const [inbox, setInbox] = useState<Inbox>({ unread: 0, items: [], next: null });
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useId();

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

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  const { unread, items, next } = inbox;
  const count = unread > 99 ? '99+' : String(unread);
  return (
    <div className="bell" ref={root}>
      <style href="notify-bell" precedence="default">
        {CSS}
      </style>
      <button
        ref={button}
        type="button"
        className="bell-button"
        aria-expanded={open}
        aria-controls={panel}
        aria-label={unread ? `Notifications, ${count} non lues` : 'Notifications'}
        onClick={toggle}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M12 3a6 6 0 0 0-6 6v4l-2 3.5h16L18 13V9a6 6 0 0 0-6-6ZM9.8 20a2.4 2.4 0 0 0 4.4 0" />
        </svg>
        {unread > 0 && !open && <span className="bell-count">{count}</span>}
      </button>
      {open && (
        <div id={panel} className="bell-panel" role="region" aria-label="Notifications">
          {items.length === 0 ? (
            <p className="bell-empty">Aucune notification pour l&apos;instant.</p>
          ) : (
            <ul>
              {items.map((item) => (
                <li key={item.id}>
                  <Line item={item} />
                </li>
              ))}
            </ul>
          )}
          {next && (
            <button type="button" className="bell-more" onClick={more}>
              Voir les précédentes
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Line({ item: { title, body, link, at, read } }: { item: Item }) {
  const Tag = link ? 'a' : 'div';
  return (
    <Tag className="bell-item" href={link ?? undefined} data-new={read ? undefined : ''}>
      {!read && <span className="bell-hidden">Nouveau : </span>}
      <strong>{title}</strong>
      <span>{body}</span>
      <time dateTime={at}>{ago(at)}</time>
    </Tag>
  );
}

const relative = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });

/** « il y a 5 minutes », « hier », « il y a 3 jours » */
function ago(at: string) {
  const minutes = Math.floor((Date.now() - Date.parse(at)) / 60_000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return relative.format(-minutes, 'minute');
  if (minutes < 1_440) return relative.format(-Math.floor(minutes / 60), 'hour');
  return relative.format(-Math.floor(minutes / 1_440), 'day');
}

const CSS = `
.bell {
  --bell-text: #17223e;
  --bell-muted: #5b6472;
  --bell-accent: #3ea2f7;
  --bell-count: #aa272b;
  --bell-border: #cbd2e3;
  --bell-background: #ffffff;
  --bell-hover: #f1f4f9;
  position: relative;
  display: inline-block;
  color: var(--bell-text);
  font-size: 0.9375rem;
  line-height: 1.45;
}
.bell button { border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
.bell-button {
  position: relative;
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  padding: 0;
  border-radius: 50%;
}
.bell .bell-button:hover, .bell .bell-more:hover { background: var(--bell-hover); }
.bell-count {
  position: absolute;
  top: 0.1rem;
  right: 0;
  min-width: 1.25rem;
  padding: 0 0.3rem;
  border-radius: 999px;
  background: var(--bell-count);
  color: #ffffff;
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1.25rem;
  text-align: center;
}
.bell-panel {
  position: absolute;
  z-index: 50;
  top: calc(100% + 0.4rem);
  right: 0;
  width: min(22rem, calc(100vw - 2rem));
  max-height: min(30rem, 70vh);
  overflow-y: auto;
  border: 1px solid var(--bell-border);
  border-radius: 12px;
  background: var(--bell-background);
  box-shadow: 0 10px 28px rgb(23 34 62 / 0.16);
}
.bell-panel ul { margin: 0; padding: 0; list-style: none; }
.bell-panel li + li { border-top: 1px solid var(--bell-border); }
.bell-item {
  display: grid;
  gap: 0.15rem;
  padding: 0.8rem 1rem;
  color: inherit;
  text-decoration: none;
  overflow-wrap: anywhere;
}
a.bell-item:hover { background: var(--bell-hover); }
.bell-item[data-new] { box-shadow: inset 3px 0 0 var(--bell-accent); }
.bell-item time, .bell-empty { color: var(--bell-muted); font-size: 0.8125rem; }
.bell-empty { margin: 0; padding: 1.25rem 1rem; }
.bell-more { width: 100%; padding: 0.8rem 1rem; font-weight: 600; }
.bell-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
`;
