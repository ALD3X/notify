import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import { getAlertDevices, getAlerting, getSession } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { Channels } from './channels';
import { SettingsForm } from './settings-form';

/** L'adresse que la personne utilise en ce moment, proposée par défaut. */
async function currentAddress() {
  const sent = await headers();
  const protocol = sent.get('x-forwarded-proto')?.split(',')[0] ?? 'http';
  return `${protocol}://${sent.get('x-forwarded-host') ?? sent.get('host')}`;
}

export default async function AlertSettingsPage() {
  const { admin, email, timezone } = await getSession();
  if (!admin) notFound();
  const [{ settings, channels, dryRun }, { publicKey }, address] = await Promise.all([
    getAlerting(),
    getAlertDevices(),
    currentAddress(),
  ]);

  return (
    <>
      {dryRun && (
        <div className="notice">
          <p>
            Le service tourne en simulation : les alertes s&apos;affichent dans ses logs, mais ne
            partent pas. Les essais, eux, partent vraiment.
          </p>
        </div>
      )}
      <Panel
        title="Par email"
        description="Envoyés par SendGrid, comme ceux des apps. Sans adresse, aucun email d'alerte ne part."
      >
        <SettingsForm settings={settings} address={address} email={email} />
      </Panel>
      <Panel
        title="Par push"
        description="Sur ordinateur et sur téléphone, sans passer par Firebase : ces push arrivent même quand c'est lui qui pose problème."
      >
        {publicKey ? (
          <p>
            Chaque personne ajoute ses appareils depuis son compte.{' '}
            <Link href="/account">Ajouter les vôtres</Link>
          </p>
        ) : (
          <p>
            Ajoutez d&apos;abord la variable <code>ENCRYPTION_KEY</code> à l&apos;API, comme expliqué
            dans le README.
          </p>
        )}
      </Panel>
      <Panel
        title="Salons et autres outils"
        description="Chacun a une adresse web à appeler. Elle vaut un mot de passe : elle est chiffrée et ne sera plus affichée."
      >
        <Channels
          channels={channels.map((channel) => ({
            ...channel,
            lastAt: channel.lastAt && formatDateTime(channel.lastAt, timezone),
          }))}
          canAdd={publicKey !== null}
        />
      </Panel>
    </>
  );
}
