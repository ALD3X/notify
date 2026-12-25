'use client';

export interface Item {
  id: string;
  title: string;
  body: string;
  /** La page à ouvrir. */
  link: string | null;
  at: string;
  read: boolean;
}

export function Line({ item: { title, body, link, at, read } }: { item: Item }) {
  const Tag = link ? 'a' : 'div';
  return (
    <Tag className="bell-item" href={link ?? undefined} data-new={read ? undefined : ''}>
      {!read && <span className="bell-hidden">Nouveau : </span>}
      <strong>{title}</strong>
      <span>{body}</span>
      <time dateTime={at}>{ago(at)}</time>
    </Tag>
  );
}

const relative = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });

/** « il y a 5 minutes », « hier », « il y a 3 jours » */
function ago(at: string) {
  const minutes = Math.floor((Date.now() - Date.parse(at)) / 60_000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return relative.format(-minutes, 'minute');
  if (minutes < 1_440) return relative.format(-Math.floor(minutes / 60), 'hour');
  return relative.format(-Math.floor(minutes / 1_440), 'day');
}
