import { formatDateTime } from '@/lib/format-date';
import type { AppDetails } from '@/lib/types';

/** D'où vient la clé Firebase en place, pour la retrouver dans Google Cloud. */
export function KeyOrigin({ app }: { app: AppDetails }) {
  const { keyId, addedAt, addedBy } = app.firebase!;
  if (!addedAt) return <p>Clé lue dans un fichier du serveur.</p>;
  return (
    <p>
      Clé {keyId && <code>{keyId.slice(0, 8)}…</code>} déposée le{' '}
      {formatDateTime(addedAt, app.timezone)} par {addedBy}.
    </p>
  );
}
