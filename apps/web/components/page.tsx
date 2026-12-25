import type { ReactNode } from 'react';

interface PageHeaderProps {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}

export function PageHeader({ title, description, actions }: PageHeaderProps) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions}
    </header>
  );
}

interface PanelProps {
  /** Pour y mener depuis une autre page. */
  id?: string;
  title: string;
  description?: ReactNode;
  /** À droite du titre : légende ou bouton. */
  aside?: ReactNode;
  children: ReactNode;
}

export function Panel({ id, title, description, aside, children }: PanelProps) {
  return (
    <section className="panel" id={id}>
      <div className="panel-header">
        <div>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {aside}
      </div>
      <div className="panel-body">{children}</div>
    </section>
  );
}
