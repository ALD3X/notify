import type { Metadata } from 'next';
import { getChoices } from '@/lib/public-api';
import type { Channel } from '@/lib/types';

export const metadata: Metadata = { title: { absolute: 'Vos notifications' }, description: '' };

const channelNames: [Channel, string][] = [
  ['email', 'Par email'],
  ['push', 'Notification push'],
  ['inbox', "Dans l'app"],
];

/** Ouverte par le lien d'un email, sans connexion. */
export default async function PreferencesPage({
  params,
  searchParams,
}: PageProps<'/preferences/[token]'>) {
  const { token } = await params;
  const { saved } = await searchParams;
  const choices = await getChoices(token);
  if (!choices) {
    return (
      <main className="public">
        <h1>Ce lien n&apos;est plus valable</h1>
        <p>Ouvrez celui d&apos;un email plus récent, ou répondez à l&apos;un d&apos;eux.</p>
      </main>
    );
  }

  const { name, logo, event, preferences } = choices;
  /** Le message d'où vient la personne, si elle le reçoit encore. */
  const from = preferences.find((p) => p.event === event && p.channels.email);
  return (
    <main className="public">
      {logo ? <img src={logo} alt={name} /> : <strong>{name}</strong>}
      <h1>Vos notifications</h1>
      {preferences.length === 0 ? (
        <p>{name} n&apos;envoie que des messages indispensables, comme vos confirmations.</p>
      ) : (
        <form method="post" action={`/preferences/${encodeURIComponent(token)}/choices`}>
          <p>Choisissez ce que vous voulez recevoir. Vous pouvez changer d&apos;avis à tout moment.</p>
          {saved === 'yes' && <p role="status">Vos choix sont enregistrés.</p>}
          {saved === 'no' && (
            <p role="alert" className="form-error">
              Vos choix n&apos;ont pas pu être enregistrés. Réessayez dans un instant.
            </p>
          )}
          {from && (
            <button type="submit" name="stop" value={`${from.event} email`}>
              Ne plus recevoir « {from.label} » par email
            </button>
          )}
          <ul>
            {preferences.map(({ event, label, channels }) => (
              <li key={event} role="group" aria-label={label}>
                <strong>{label}</strong>
                {channelNames
                  .filter(([channel]) => channels[channel] !== undefined)
                  .map(([channel, text]) => (
                    <label key={channel} className="check">
                      <input
                        type="checkbox"
                        name="accepted"
                        value={`${event} ${channel}`}
                        defaultChecked={channels[channel]}
                      />
                      {text}
                      <input type="hidden" name="shown" value={`${event} ${channel}`} />
                    </label>
                  ))}
              </li>
            ))}
          </ul>
          <button type="submit" className="secondary">
            Enregistrer mes choix
          </button>
        </form>
      )}
    </main>
  );
}
