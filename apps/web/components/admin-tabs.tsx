'use client';

import { usePathname } from 'next/navigation';
import { Tabs } from '@/components/tabs';

const TABS = [
  { href: '/admin/users', label: 'Personnes' },
  { href: '/admin/roles', label: 'Rôles' },
  { href: '/admin/sso', label: 'Connexion' },
  { href: '/admin/microsoft', label: 'Microsoft 365' },
  { href: '/admin/history', label: 'Historique' },
];

export function AdminTabs() {
  const pathname = usePathname();
  return (
    <Tabs
      label="Pages d'administration"
      tabs={TABS.map((tab) => ({ ...tab, active: pathname.startsWith(tab.href) }))}
    />
  );
}
