import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import { Table } from '@/components/table';
import { getMicrosoft, getSession } from '@/lib/api';
import { appPath } from '@/lib/api-call';
import { MicrosoftAssistant } from './microsoft-assistant';
import { Registration } from './registration';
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
