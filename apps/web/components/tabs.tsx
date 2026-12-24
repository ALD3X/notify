import { Link } from '@/components/link';

export interface Tab {
  href: string;
  label: string;
  active: boolean;
}

export function Tabs({ label, tabs }: { label: string; tabs: Tab[] }) {
  return (
    <nav className="tabs" aria-label={label}>
      {tabs.map(({ href, label, active }) => (
        <Link key={href} href={href} aria-current={active ? 'page' : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
