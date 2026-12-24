'use client';

import { Link } from '@/components/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { readPeriod, withQuery } from '@/lib/period';

export function AppTabs({ app }: { app: string }) {
  const pathname = usePathname();
  const period = readPeriod(Object.fromEntries(useSearchParams()));
  const root = `/apps/${app}`;
  const tabs = [
    { href: withQuery(root, period), label: 'Statistiques', active: pathname === root },
    {
      href: withQuery(`${root}/log`, period),
      label: 'Journal',
      active: pathname === `${root}/log`,
    },
    {
      href: `${root}/messages`,
      label: 'Messages',
      active:
        pathname.startsWith(`${root}/messages`) || pathname === `${root}/new-message`,
    },
    {
      href: `${root}/settings`,
      label: 'Accès et réglages',
      active: pathname === `${root}/settings`,
    },
  ];
  return (
    <nav className="tabs" aria-label={`Pages de ${app}`}>
      {tabs.map(({ href, label, active }) => (
        <Link key={href} href={href} aria-current={active ? 'page' : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
