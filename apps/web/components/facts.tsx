import type { ReactNode } from 'react';
import { plural } from '@/lib/format';
import { daysLeft, formatDay } from '@/lib/microsoft';

/** Un réglage et sa valeur, dans une liste « facts ». */
export const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div>
    <dt>{name}</dt>
    <dd>
      <div>{children}</div>
    </dd>
  </div>
);

/** Jusqu'à quand sert un secret, ou depuis quand il ne sert plus. */
export function SecretLife({ expiresOn, timezone }: { expiresOn: string; timezone: string }) {
  const days = daysLeft(expiresOn, timezone);
  if (days > 30) return <>Valable jusqu&apos;au {formatDay(expiresOn)}</>;
  return (
    <span className={days > 7 ? 'badge warning' : 'badge error'}>
      {days > 0
        ? `Expire dans ${plural(days, 'jour', 'jours')}`
        : `Expiré depuis le ${formatDay(expiresOn)}`}
    </span>
  );
}
