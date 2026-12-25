'use client';

import { useEffect, useState, useTransition } from 'react';
import { FormError } from '@/components/form';
import { addDevice, removeDevice } from '@/lib/alert-device-actions';
import { subscribeToAlerts } from '@/lib/alert-push';

/** Retient lequel des appareils de la liste est celui-ci. */
const HERE = 'alert-device';

interface Props {
  publicKey: string;
  devices: { id: string; name: string; added: string }[];
}

export function Devices({ publicKey, devices }: Props) {
  const [here, setHere] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const active = devices.some((device) => device.id === here);

  useEffect(() => {
    try {
      setHere(localStorage.getItem(HERE));
    } catch {
      // Stockage bloqué : l'appareil est seulement moins facile à reconnaître.
    }
  }, []);

  function activate() {
    startTransition(async () => {
      try {
        const added = await addDevice(await subscribeToAlerts(publicKey));
        if (!added.ok) throw new Error(added.error);
        setError(undefined);
        setHere(added.data.id);
        try {
          localStorage.setItem(HERE, added.data.id);
        } catch {}
      } catch (e) {
        setError((e as Error).message);
      }
    });
  }

  return (
    <>
      {devices.length > 0 && (
        <ul className="keys">
          {devices.map((device) => (
            <li key={device.id}>
              <div>
                <strong>{device.name}</strong>
                {device.id === here && <span className="badge info">Cet appareil</span>}
                <p>Ajouté le {device.added}.</p>
              </div>
              <button
                type="button"
                className="secondary"
                disabled={pending}
                aria-label={`Retirer ${device.name}`}
                onClick={() =>
                  startTransition(async () => setError((await removeDevice(device.id)).error))
                }
              >
                Retirer
              </button>
            </li>
          ))}
        </ul>
      )}
      {!active && (
        <button type="button" disabled={pending} onClick={activate}>
          {pending ? 'Activation en cours' : 'Recevoir les alertes sur cet appareil'}
        </button>
      )}
      <FormError>{error}</FormError>
    </>
  );
}
