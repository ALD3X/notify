'use client';

import {
  LayoutDashboard,
  type LucideIcon,
  Plus,
  ScrollText,
  Settings2,
  TriangleAlert,
} from 'lucide-react';
import { usePathname, useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { Link } from '@/components/link';
import { readPeriod, withQuery } from '@/lib/period';
import type { Session } from '@/lib/types';

interface Props {
  apps: string[];
  session: Session;
  /** Une page vient d'être choisie. */
  onNavigate: () => void;
}

export function Navigation({ apps, session, onNavigate }: Props) {
  const pathname = usePathname();
  // La période choisie suit d'une page à l'autre.
  const period = readPeriod(Object.fromEntries(useSearchParams()));

  const link = (href: string, active: boolean, content: ReactNode, Icon?: LucideIcon) => (
    <Link href={href} aria-current={active ? 'page' : undefined} onClick={onNavigate}>
      {Icon && <Icon aria-hidden />}
      {content}
    </Link>
  );
  const alerts = (
    <>
      Alertes
      {session.waitingAlerts > 0 && (
        <span className="count">
          {session.waitingAlerts}
          <span className="hidden"> en attente</span>
        </span>
      )}
    </>
  );

  return (
    <nav id="navigation" aria-label="Navigation principale">
      {link(withQuery('/', period), pathname === '/', "Vue d'ensemble", LayoutDashboard)}
      {link(withQuery('/log', period), pathname === '/log', 'Journal', ScrollText)}
      {link('/alerts', pathname.startsWith('/alerts'), alerts, TriangleAlert)}
      {session.admin &&
        link('/admin/users', pathname.startsWith('/admin/'), 'Administration', Settings2)}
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
      {session.createApps && link('/new-app', pathname === '/new-app', 'Ajouter une app', Plus)}
    </nav>
  );
}
