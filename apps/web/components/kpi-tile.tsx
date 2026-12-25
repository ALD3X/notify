import type { ReactNode } from 'react';

interface TileProps {
  label: string;
  value: ReactNode;
  delta?: ReactNode;
  /** Le premier chiffre, celui qu'on vient chercher. */
  lead?: boolean;
  children?: ReactNode;
}

export function Tile({ label, value, delta, lead, children }: TileProps) {
  return (
    <div className={lead ? 'lead' : undefined}>
      <dt>{label}</dt>
      <dd>
        <span className="value">
          {value} {delta}
        </span>
        <small>{children}</small>
      </dd>
    </div>
  );
}
