'use client';

import { Menu, X } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link } from '@/components/link';
import { Navigation } from '@/components/navigation';
import { Topbar } from '@/components/topbar';
import type { Session } from '@/lib/types';

interface Props {
  apps: string[];
  session: Session;
  children: ReactNode;
}

/** Même découpage que le shell partagé de DVGroup : barre latérale, barre du haut, page. */
export function AppShell({ apps, session, children }: Props) {
  const [open, setOpen] = useState(false); // sur petit écran seulement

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
        <Navigation apps={apps} session={session} onNavigate={() => setOpen(false)} />
      </aside>
      <div>
        <Topbar email={session.email} waitingAlerts={session.waitingAlerts} />
        <main>{children}</main>
      </div>
    </div>
  );
}
