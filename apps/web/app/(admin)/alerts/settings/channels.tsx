'use client';

import { useActionState, useState, useTransition } from 'react';
import { Field, FormError, keepValues } from '@/components/form';
import { addChannel, removeChannel, testChannel } from '@/lib/alert-actions';
import { channelKindName } from '@/lib/alerts';
import type { AlertChannel, ChannelKind } from '@/lib/types';

/** Où trouver l'adresse, selon l'outil. */
const HELP: Record<ChannelKind, string> = {
  teams:
    "Dans Teams, l'app Workflows crée cette adresse pour un canal, avec un modèle qui publie à la réception d'un webhook.",
  slack:
    "Dans Slack, une app avec « Incoming Webhooks » activé donne une adresse par canal. Mattermost et Rocket.Chat acceptent le même format.",
  webhook:
    "L'outil reçoit chaque alerte en JSON, avec un POST. Le détail du format est dans le README.",
};

interface Props {
  /** lastAt est déjà prêt à afficher. */
  channels: AlertChannel[];
  canAdd: boolean;
}

export function Channels({ channels, canAdd }: Props) {
  return (
    <>
      {channels.length > 0 && (
        <ul className="keys">
          {channels.map((channel) => (
            <Row key={channel.id} channel={channel} />
          ))}
        </ul>
      )}
      {/* Un salon de plus : le formulaire repart à vide. */}
      {canAdd && <AddChannel key={channels.length} />}
    </>
  );
}

function AddChannel() {
  const [state, action, pending] = useActionState(addChannel, {});
  const [kind, setKind] = useState<ChannelKind>('teams');

  return (
    <form action={action} onReset={keepValues} className="form">
      <h3>Ajouter un salon</h3>
      <div className="pair">
        <div className="field">
          <label htmlFor="kind">Outil</label>
          <select
            id="kind"
            name="kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as ChannelKind)}
          >
            {Object.entries(channelKindName).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <Field
          id="name"
          label="Nom"
          placeholder="Astreinte"
          maxLength={60}
          autoComplete="off"
          required
        />
      </div>
      <Field
        id="url"
        label="Adresse"
        hint={HELP[kind]}
        type="url"
        placeholder="https://"
        autoComplete="off"
        required
      />
      <FormError>{state.error}</FormError>
      <button type="submit" className="secondary" disabled={pending}>
        Ajouter
      </button>
    </form>
  );
}

function Row({ channel }: { channel: AlertChannel }) {
  const [result, setResult] = useState<{ error?: string; saved?: boolean }>({});
  const [pending, startTransition] = useTransition();

  function remove() {
    if (!confirm(`Retirer ${channel.name} ? Les règles qui l'utilisent ne le préviendront plus.`)) {
      return;
    }
    startTransition(async () => setResult(await removeChannel(channel.id)));
  }

  return (
    <li>
      <div>
        <strong>{channel.name}</strong>
        {channelKindName[channel.kind]}, <code>{channel.host}</code>
        <p>
          {channel.lastError
            ? `Dernier message en échec : ${channel.lastError}`
            : channel.lastAt
              ? `Dernier message le ${channel.lastAt}.`
              : 'Aucun message pour le moment.'}
        </p>
        <FormError>{result.error}</FormError>
        <span role="status">{result.saved && !pending && 'Essai parti.'}</span>
      </div>
      <div className="confirm">
        <button
          type="button"
          className="secondary"
          disabled={pending}
          aria-label={`Envoyer un essai à ${channel.name}`}
          onClick={() => startTransition(async () => setResult(await testChannel(channel.id)))}
        >
          Envoyer un essai
        </button>
        <button
          type="button"
          className="secondary"
          disabled={pending}
          aria-label={`Retirer ${channel.name}`}
          onClick={remove}
        >
          Retirer
        </button>
      </div>
    </li>
  );
}
