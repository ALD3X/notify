'use client';

import { usePathname } from 'next/navigation';
import { Tabs } from '@/components/tabs';

const TABS = [
  { href: '/admin/users', label: 'Personnes' },
  { href: '/admin/roles', label: 'Rôles' },
  { href: '/admin/history', label: 'Historique' },
];

export function AdminTabs() {
  const pathname = usePathname();
  return (
    <Tabs
      label="Pages des personnes et des rôles"
      tabs={TABS.map((tab) => ({ ...tab, active: pathname.startsWith(tab.href) }))}
    />
  );
}
