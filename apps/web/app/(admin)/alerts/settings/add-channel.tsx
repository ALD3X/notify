'use client';

import { useActionState, useState } from 'react';
import { Field, FormError, keepValues } from '@/components/form';
import { addChannel } from '@/lib/alert-channel-actions';
import { channelKindName } from '@/lib/alert-rules';
import type { ChannelKind } from '@/lib/types';

/** Où trouver l'adresse, selon l'outil. */
const HELP: Record<ChannelKind, string> = {
  teams:
    "Dans Teams, l'app Workflows crée cette adresse pour un canal, avec un modèle qui publie à la réception d'un webhook.",
  slack:
    "Dans Slack, une app avec « Incoming Webhooks » activé donne une adresse par canal. Mattermost et Rocket.Chat acceptent le même format.",
  webhook:
    "L'outil reçoit chaque alerte en JSON, avec un POST. Le détail du format est dans le README.",
};

export function AddChannel() {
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
