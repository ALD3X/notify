import { CopyBlock } from '@/components/copy-block';
import type { NewLink } from '@/lib/account-actions';
import { formatDateTime } from '@/lib/format-date';
import type { LoginOptions } from '@/lib/types';

interface Props extends LoginOptions {
  link: NewLink;
  timezone: string;
}

/** Ce qu'il faut transmettre à la personne. Le lien n'est affiché qu'une fois. */
export function AccessLink({ link, timezone, sso, passwords }: Props) {
  if (!passwords) {
    return (
      <div className="notice" role="status">
        <p>
          <strong>{link.email} peut entrer avec son compte {sso}.</strong> Il ne reste qu&apos;à lui
          donner l&apos;adresse du dashboard.
        </p>
        <CopyBlock label="Adresse à transmettre" text={new URL(link.url).origin} />
      </div>
    );
  }
  return (
    <div className="notice" role="status">
      <p>
        <strong>Transmettez ce lien à {link.email}, il ne sera plus affiché.</strong> Il
        permet de choisir son mot de passe, sert une seule fois et expire le{' '}
        {formatDateTime(link.expiresAt, timezone)}.
        {sso && ` Elle peut aussi entrer directement avec son compte ${sso}.`}
      </p>
      <CopyBlock label="Lien à transmettre" text={link.url} />
    </div>
  );
}
