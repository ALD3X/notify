import type { ReactNode } from 'react';
import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import { Table } from '@/components/table';
import { appPath, getMicrosoft, getSession } from '@/lib/api';
import { formatDateTime, plural } from '@/lib/format';
import { daysLeft, formatDay } from '@/lib/microsoft';
import type { MicrosoftLink } from '@/lib/types';
import { MicrosoftAssistant } from './microsoft-assistant';
import { RemoveRegistration } from './remove-registration';

export default async function MicrosoftPage() {
  const [microsoft, { email, timezone }] = await Promise.all([getMicrosoft(), getSession()]);
  const { link, apps, canSave } = microsoft;

  return (
    <>
      <Panel
        title="Microsoft 365"
        description={
          link
            ? undefined
            : "Un email peut partir d'une vraie boîte de l'entreprise : une adresse partagée comme support@…, ou celle de la personne qui l'envoie depuis une app. Il reste dans ses éléments envoyés, et les réponses lui reviennent."
        }
      >
        {link && <Registration link={link} timezone={timezone} />}
        {canSave || link ? (
          <MicrosoftAssistant microsoft={microsoft} email={email} />
        ) : (
          <p>
            Pour relier le service ici, ajoutez d&apos;abord la variable <code>ENCRYPTION_KEY</code>{' '}
            à l&apos;API, comme expliqué dans le README.
          </p>
        )}
      </Panel>

      {link && apps.length > 0 && (
        <Panel
          title="Ce que chaque app peut faire"
          description="Une app n'écrit que depuis les adresses que vous lui ouvrez. Les autres sont refusées."
        >
          <Table label="Ce que chaque app peut faire" className="rows">
            <thead>
              <tr>
                <th>App</th>
                <th>Son expéditeur habituel</th>
                <th>Adresses ouvertes</th>
              </tr>
            </thead>
            <tbody>
              {apps.map(({ id, senders, sender }) => (
                <tr key={id}>
                  <td data-main>
                    <Link href={`${appPath(id)}/settings#microsoft`}>{id}</Link>
                  </td>
                  <td>{sender ?? 'Par SendGrid'}</td>
                  <td>{senders.join(', ') || 'Aucune'}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Panel>
      )}

      {link && (
        <Panel
          title="Retirer Microsoft 365"
          description="Les emails qui passent par lui ne partiront plus. Les autres ne changent pas."
        >
          <RemoveRegistration apps={apps.filter(({ sender }) => sender).map(({ id }) => id)} />
        </Panel>
      )}
    </>
  );
}

function Registration({ link, timezone }: { link: MicrosoftLink; timezone: string }) {
  const days = daysLeft(link.expiresOn, timezone);
  return (
    <dl className="facts">
      <Fact name="Annuaire">
        <code>{link.tenant}</code>
      </Fact>
      <Fact name="Inscription">
        <code>{link.clientId}</code>
      </Fact>
      <Fact name="Secret client">
        {days > 30 ? (
          <>Valable jusqu&apos;au {formatDay(link.expiresOn)}</>
        ) : (
          <span className={days > 7 ? 'badge warning' : 'badge error'}>
            {days > 0
              ? `Expire dans ${plural(days, 'jour', 'jours')}`
              : `Expiré depuis le ${formatDay(link.expiresOn)}`}
          </span>
        )}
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

const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div>
    <dt>{name}</dt>
    <dd>
      <div>{children}</div>
    </dd>
  </div>
);
