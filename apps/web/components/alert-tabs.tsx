'use client';

import { usePathname } from 'next/navigation';
import { Tabs } from '@/components/tabs';

/** Les règles et les moyens d'alerte sont réservés aux administrateurs. */
export function AlertTabs({ admin }: { admin: boolean }) {
  const pathname = usePathname();
  const tabs = [
    { href: '/alerts', label: 'En cours' },
    { href: '/alerts/past', label: 'Passées' },
    ...(admin
      ? [
          { href: '/alerts/rules', label: 'Qui prévenir' },
          { href: '/alerts/settings', label: "Moyens d'alerte" },
        ]
      : []),
  ];
  const current = tabs.findLast(({ href }) => pathname.startsWith(href));
  return (
    <Tabs
      label="Pages des alertes"
      tabs={tabs.map((tab) => ({ ...tab, active: tab === current }))}
    />
  );
}
