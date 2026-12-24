import { Panel } from '@/components/page';
import { getApp, NOTIFY_URL } from '@/lib/api';
import { formatDateTime, plural } from '@/lib/format';
import { DeleteApp } from './delete-app';
import { FirebaseKey } from './firebase-key';
import { KeyManager } from './key-manager';
import { SenderForm } from './sender-form';

export default async function SettingsPage({ params }: PageProps<'/apps/[id]/settings'>) {
  const app = await getApp((await params).id);
  const { firebase } = app;
  const date = (iso: string) => formatDateTime(iso, app.timezone);

  return (
    <>
      <Panel
        title="Clés d'accès"
        description={`L'app envoie sa clé avec chaque appel. Une clé ne donne accès qu'aux messages de ${app.id}. Sans clé, aucun accès.`}
      >
        <KeyManager
          app={app.id}
          notifyUrl={NOTIFY_URL}
          keys={app.keys.map((key) => ({
            id: key.id,
            name: key.name,
            hint: key.hint,
            created: date(key.createdAt),
            lastUsed: key.lastUsedAt && date(key.lastUsedAt),
          }))}
        />
      </Panel>

      <Panel title="Expéditeur des emails">
        <SenderForm app={app.id} name={app.senderName} email={app.senderEmail} />
      </Panel>

      <Panel title="Push">
        <div className="flow">
          {firebase ? (
            <p>
              Relié au projet Firebase <strong>{firebase.project}</strong>.{' '}
              {plural(app.devices, 'appareil enregistré', 'appareils enregistrés')}.
              <br />
              {firebase.addedAt ? (
                <>
                  Clé {firebase.keyId && <code>{firebase.keyId.slice(0, 8)}…</code>} déposée
                  le {date(firebase.addedAt)} par {firebase.addedBy}.
                </>
              ) : (
                'Clé lue dans un fichier du serveur.'
              )}
            </p>
          ) : (
            <p>Aucune clé Firebase : cette app ne peut pas envoyer de push.</p>
          )}
          {app.canSaveFirebaseKey ? (
            <FirebaseKey
              app={app.id}
              linked={firebase !== null}
              removable={firebase?.addedAt != null}
            />
          ) : (
            <p>
              Pour déposer une clé ici, ajoutez d&apos;abord la variable{' '}
              <code>ENCRYPTION_KEY</code> à l&apos;API, comme expliqué dans le README.
            </p>
          )}
          <p className="hint">
            Ce fichier vient de la{' '}
            <a href="https://console.firebase.google.com/project/_/settings/serviceaccounts/adminsdk">
              console Firebase
            </a>{' '}
            : Paramètres, onglet Comptes de service, «&nbsp;Générer une clé privée&nbsp;». Il
            est chiffré, et ne peut plus être relu ensuite. Pour l&apos;iPhone, la clé{' '}
            <code>.p8</code> d&apos;Apple se dépose dans la console Firebase, pas ici.
          </p>
        </div>
      </Panel>

      <Panel
        title="Supprimer l'app"
        description="Ses clés, ses messages, ses appareils et ses statistiques sont effacés. C'est définitif."
      >
        <DeleteApp app={app.id} />
      </Panel>
    </>
  );
}
