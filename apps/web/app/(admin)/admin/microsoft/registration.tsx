import { Fact, SecretLife } from '@/components/facts';
import { formatDateTime } from '@/lib/format-date';
import type { MicrosoftLink } from '@/lib/types';

export function Registration({ link, timezone }: { link: MicrosoftLink; timezone: string }) {
  return (
    <dl className="facts">
      <Fact name="Annuaire">
        <code>{link.tenant}</code>
      </Fact>
      <Fact name="Inscription">
        <code>{link.clientId}</code>
      </Fact>
      <Fact name="Secret client">
        <SecretLife expiresOn={link.expiresOn} timezone={timezone} />
        <p>
          Déposé le {formatDateTime(link.savedAt, timezone)} par {link.savedBy}.
        </p>
      </Fact>
      <Fact name="Boîtes ouvertes">
        {link.everywhere ? (
          <>
            <span className="badge warning">Toutes celles de l&apos;entreprise</span>
            <p>Pour n&apos;en ouvrir que certaines, suivez l&apos;étape «&nbsp;Boîtes ouvertes&nbsp;».</p>
          </>
        ) : link.testedAt ? (
          'Celles choisies dans Exchange'
        ) : (
          <span className="badge warning">À choisir</span>
        )}
      </Fact>
      <Fact name="Dernier essai réussi">
        {link.testedAt ? formatDateTime(link.testedAt, timezone) : 'Aucun'}
      </Fact>
    </dl>
  );
}
