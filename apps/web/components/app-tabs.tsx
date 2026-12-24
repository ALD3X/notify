'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { Tabs } from '@/components/tabs';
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
      active: ['messages', 'new-message', 'copy-messages'].some((page) =>
        pathname.startsWith(`${root}/${page}`),
      ),
    },
    {
      href: `${root}/settings`,
      label: 'Accès et réglages',
      active: pathname.startsWith(`${root}/settings`),
    },
  ];
  return <Tabs label={`Pages de ${app}`} tabs={tabs} />;
}
