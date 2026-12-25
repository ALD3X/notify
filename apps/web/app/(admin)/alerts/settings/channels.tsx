'use client';

import { useState, useTransition } from 'react';
import { FormError } from '@/components/form';
import { removeChannel, testChannel } from '@/lib/alert-channel-actions';
import { channelKindName } from '@/lib/alert-rules';
import type { AlertChannel } from '@/lib/types';
import { AddChannel } from './add-channel';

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
