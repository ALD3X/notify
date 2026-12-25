'use client';

// Copie le dossier bell dans une app React, avec sa route (voir docs/using-notify.md). Le navigateur
// n'appelle que ton app : elle seule sait qui est connecté, et a la clé du service. Les couleurs se
// changent dans styles.ts.

import { useCallback, useId } from 'react';
import { Line } from './line';
import { CSS } from './styles';
import { useDismiss } from './use-dismiss';
import { useInbox } from './use-inbox';

interface Props {
  /** La route de l'app qui lit la cloche. */
  url?: string;
  /** Secondes entre deux lectures, tant que la page est visible. */
  every?: number;
}

/** Les messages reçus dans l'app, et le nombre de ceux qui n'ont pas été lus. */
export function Bell({ url = '/api/inbox', every = 60 }: Props) {
  const { inbox, open, setOpen, toggle, more } = useInbox(url, every);
  const close = useCallback(() => setOpen(false), [setOpen]);
  const { root, button } = useDismiss(open, close);
  const panel = useId();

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
