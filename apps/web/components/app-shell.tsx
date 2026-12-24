'use client';

import { LayoutDashboard, LogOut, Menu, Plus, ScrollText, X } from 'lucide-react';
import { Link } from '@/components/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { logout } from '@/lib/session-actions';
import { readPeriod, withQuery } from '@/lib/period';

interface Props {
  apps: string[];
  email: string;
  children: ReactNode;
}

/** Même découpage que le shell partagé de DVGroup : barre latérale, barre du haut, page. */
export function AppShell({ apps, email, children }: Props) {
  const pathname = usePathname();
  // La période choisie suit d'une page à l'autre.
  const period = readPeriod(Object.fromEntries(useSearchParams()));
  const [open, setOpen] = useState(false); // sur petit écran seulement

  const link = (href: string, active: boolean, content: ReactNode) => (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      onClick={() => setOpen(false)}
    >
      {content}
    </Link>
  );

  return (
    <div className="shell">
      <aside className="sidebar" data-open={open || undefined}>
        <div className="brand">
          <Link href="/">
            <strong>Notifications</strong>
            <span>DVGroup</span>
          </Link>
          <button
            type="button"
            className="menu-toggle"
            aria-expanded={open}
            aria-controls="navigation"
            onClick={() => setOpen(!open)}
          >
            {open ? <X aria-hidden /> : <Menu aria-hidden />}
            Menu
          </button>
        </div>
        <nav id="navigation" aria-label="Navigation principale">
          {link(
            withQuery('/', period),
            pathname === '/',
            <>
              <LayoutDashboard aria-hidden />
              Vue d&apos;ensemble
            </>,
          )}
          {link(
            withQuery('/log', period),
            pathname === '/log',
            <>
              <ScrollText aria-hidden />
              Journal
            </>,
          )}
          <h2>Apps</h2>
          <ul>
            {apps.map((id) => (
              <li key={id}>
                {link(
                  withQuery(`/apps/${id}`, period),
                  pathname === `/apps/${id}` || pathname.startsWith(`/apps/${id}/`),
                  id,
                )}
              </li>
            ))}
          </ul>
          {link(
            '/new-app',
            pathname === '/new-app',
            <>
              <Plus aria-hidden />
              Ajouter une app
            </>,
          )}
        </nav>
      </aside>
      <div>
        <header className="topbar">
          <span className="account">{email}</span>
          <form action={logout}>
            <button type="submit" className="quiet">
              <LogOut aria-hidden />
              Se déconnecter
            </button>
          </form>
        </header>
        <main>{children}</main>
      </div>
    </div>
  );
}
