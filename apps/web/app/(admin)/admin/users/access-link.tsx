import { CopyBlock } from '@/components/copy-block';
import type { NewLink } from '@/lib/account-actions';
import { formatDateTime } from '@/lib/format';

/** Le lien à transmettre, affiché une seule fois. */
export function AccessLink({ link, timezone }: { link: NewLink; timezone: string }) {
  return (
    <div className="notice" role="status">
      <p>
        <strong>Transmettez ce lien à {link.email}, il ne sera plus affiché.</strong> Il
        permet de choisir son mot de passe, sert une seule fois et expire le{' '}
        {formatDateTime(link.expiresAt, timezone)}.
      </p>
      <CopyBlock label="Lien à transmettre" text={link.url} />
    </div>
  );
}
