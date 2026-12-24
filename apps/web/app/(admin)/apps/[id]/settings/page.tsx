import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import { getApp, NOTIFY_URL } from '@/lib/api';
import { formatCount, formatDateTime } from '@/lib/format';
import { DeleteApp } from './delete-app';
import { HoursForm } from './hours-form';
import { KeyManager } from './key-manager';
import { LimitForm } from './limit-form';
import { PushPanel } from './push/push-panel';
import { SenderForm } from './sender-form';
import { PauseButton } from './pause-button';

export default async function SettingsPage({ params }: PageProps<'/apps/[id]/settings'>) {
  const app = await getApp((await params).id);
  const { rights } = app;
  const date = (iso: string) => formatDateTime(iso, app.timezone);

  return (
    <>
      <Panel
        title="Clés d'accès"
        description={`L'app envoie sa clé avec chaque appel. Une clé ne donne accès qu'à l'app ${app.id}. Sans clé, aucun accès.`}
      >
        <KeyManager
          app={app.id}
          rights={rights}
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

      <Panel
        title="Expéditeur des emails"
        aside={
          rights.write && (
            <Link href={`/apps/${app.id}/settings/style`} className="button secondary">
              Logo, couleur et pied de page
            </Link>
          )
        }
      >
        {rights.write ? (
          <SenderForm app={app.id} name={app.senderName} email={app.senderEmail} />
        ) : (
          <p>
            {app.senderName} <code>{app.senderEmail}</code>
          </p>
        )}
      </Panel>

      <Panel
        title="Horaires d'envoi"
        description="Les emails et les push partent entre ces heures, tous les jours. Les autres attendent la prochaine ouverture. Un message urgent, comme un code de connexion, peut faire exception : c'est réglé sur sa page."
      >
        {rights.write ? (
          <HoursForm app={app.id} hours={app.hours} />
        ) : (
          <p>{app.hours ? `De ${app.hours.from} à ${app.hours.to}.` : 'À toute heure.'}</p>
        )}
      </Panel>

      <PushPanel app={app} />

      <Panel
        title="Garder la main"
        description="Suspendre les envois ne perd rien : l'app continue d'en demander, et ils attendent la reprise."
        aside={rights.write && !app.pausedAt && <PauseButton app={app.id} />}
      >
        {rights.write ? (
          <LimitForm app={app.id} limit={app.hourlyLimit} />
        ) : (
          <p>
            {app.hourlyLimit
              ? `Suspendue au-delà de ${formatCount(app.hourlyLimit)} messages par heure.`
              : 'Aucune limite de messages par heure.'}
          </p>
        )}
      </Panel>

      {rights.delete && (
        <Panel
          title="Supprimer l'app"
          description="Ses clés, ses messages, ses appareils et ses statistiques sont effacés. C'est définitif."
        >
          <DeleteApp app={app.id} />
        </Panel>
      )}
    </>
  );
}
