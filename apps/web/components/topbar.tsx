'use client';

import { CircleCheck, LogOut, TriangleAlert } from 'lucide-react';
import { Link } from '@/components/link';
import { plural } from '@/lib/format';
import { logout } from '@/lib/session-actions';
import type { Session } from '@/lib/types';

/** Quelqu'un doit-il s'occuper de quelque chose, et avec quel compte est-on là ? */
export function Topbar({ email, waitingAlerts }: Pick<Session, 'email' | 'waitingAlerts'>) {
  return (
    <header className="topbar">
      <Link href="/alerts" className="state" data-alert={waitingAlerts > 0 || undefined}>
        {waitingAlerts > 0 ? <TriangleAlert aria-hidden /> : <CircleCheck aria-hidden />}
        {waitingAlerts > 0
          ? `${plural(waitingAlerts, 'alerte attend', 'alertes attendent')} quelqu'un`
          : 'Aucune alerte en attente'}
      </Link>
      <Link href="/account" className="account">
        {email}
      </Link>
      <form action={logout}>
        <button type="submit" className="quiet">
          <LogOut aria-hidden />
          <span>Se déconnecter</span>
        </button>
      </form>
    </header>
  );
}
