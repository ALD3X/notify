import { Fact, SecretLife } from '@/components/facts';
import { formatDateTime } from '@/lib/format-date';
import type { SsoLink } from '@/lib/types';

export function Settings({ link, timezone }: { link: SsoLink; timezone: string }) {
  return (
    <dl className="facts">
      <Fact name="Fournisseur">
        {link.name}
        <p>{link.issuer}</p>
      </Fact>
      <Fact name="Identifiant du client">
        <code>{link.clientId}</code>
      </Fact>
      <Fact name="Secret client">
        {link.expiresOn ? (
          <SecretLife expiresOn={link.expiresOn} timezone={timezone} />
        ) : (
          "Sans date d'expiration"
        )}
        <p>
          Déposé le {formatDateTime(link.savedAt, timezone)} par {link.savedBy}.
        </p>
      </Fact>
      <Fact name="Mots de passe">
        {link.required ? `Désactivés : seul ${link.name} ouvre le dashboard` : 'Acceptés aussi'}
      </Fact>
      <Fact name="Dernier essai réussi">
        {link.testedAt ? formatDateTime(link.testedAt, timezone) : 'Aucun'}
      </Fact>
    </dl>
  );
}
