'use client';

import {
  CircleCheck,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  ScrollText,
  Settings2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { Link } from '@/components/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { logout } from '@/lib/session-actions';
import { plural } from '@/lib/format';
import { readPeriod, withQuery } from '@/lib/period';
import type { Session } from '@/lib/types';

interface Props {
  apps: string[];
  session: Session;
  children: ReactNode;
}

/** Même découpage que le shell partagé de DVGroup : barre latérale, barre du haut, page. */
export function AppShell({ apps, session, children }: Props) {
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
          {link(
            '/alerts',
            pathname.startsWith('/alerts'),
            <>
              <TriangleAlert aria-hidden />
              Alertes
              {session.waitingAlerts > 0 && (
                <span className="count">
                  {session.waitingAlerts}
                  <span className="hidden"> en attente</span>
                </span>
              )}
            </>,
          )}
          {session.admin &&
            link(
              '/admin/users',
              pathname.startsWith('/admin/'),
              <>
                <Settings2 aria-hidden />
                Administration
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
          {session.createApps &&
            link(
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
          <Link href="/alerts" className="state" data-alert={session.waitingAlerts > 0 || undefined}>
            {session.waitingAlerts > 0 ? <TriangleAlert aria-hidden /> : <CircleCheck aria-hidden />}
            {session.waitingAlerts > 0
              ? `${plural(session.waitingAlerts, 'alerte attend', 'alertes attendent')} quelqu'un`
              : 'Aucune alerte en attente'}
          </Link>
          <Link href="/account" className="account">
            {session.email}
          </Link>
          <form action={logout}>
            <button type="submit" className="quiet">
              <LogOut aria-hidden />
              <span>Se déconnecter</span>
            </button>
          </form>
        </header>
        <main>{children}</main>
      </div>
    </div>
  );
}
