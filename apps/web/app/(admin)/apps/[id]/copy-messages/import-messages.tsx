'use client';

import { useState, useTransition } from 'react';
import { FileDrop } from '@/components/file-drop';
import { FormError } from '@/components/form';
import { Link } from '@/components/link';
import { Table } from '@/components/table';
import { compareMessages, importMessages } from '@/lib/message-actions';
import { plural } from '@/lib/format';
import type { Comparison, MessagesFile } from '@/lib/types';

const MAX_SIZE = 4_500_000; // l'API et Next acceptent 5 Mo

const states = {
  new: { label: 'Nouveau', badge: 'badge success' },
  changed: { label: 'Modifié', badge: 'badge warning' },
  same: { label: 'Identique', badge: 'badge' },
};

interface Loaded extends Comparison {
  file: MessagesFile;
}

export function ImportMessages({ app }: { app: string }) {
  const [loaded, setLoaded] = useState<Loaded>();
  const [events, setEvents] = useState<string[]>([]);
  const [style, setStyle] = useState(false);
  const [failure, setFailure] = useState<{ error: string; link?: string }>();
  const [done, setDone] = useState<string>();
  const [pending, startTransition] = useTransition();

  function open(source: File) {
    setLoaded(undefined);
    setDone(undefined);
    startTransition(async () => {
      if (source.size > MAX_SIZE) return setFailure({ error: 'Ce fichier est trop gros.' });
      const file = await source.text().then(JSON.parse).catch(() => null);
      if (!file) return setFailure({ error: "Ce fichier n'est pas un export de messages." });
      const result = await compareMessages(app, file);
      if (!result.ok) return setFailure(result);
      setFailure(undefined);
      setLoaded({ ...result.data, file });
      const useful = result.data.messages.filter(({ state }) => state !== 'same');
      setEvents(useful.map(({ event }) => event));
      setStyle(result.data.style);
    });
  }

  function load({ file }: Loaded) {
    startTransition(async () => {
      const result = await importMessages(app, file, { events, style });
      setFailure(result.ok ? undefined : result);
      if (!result.ok) return;
      setLoaded(undefined);
      setDone(
        `${plural(result.data.count, 'message importé', 'messages importés')}${style ? ', avec l’habillage' : ''}.`,
      );
    });
  }

  const toggle = (event: string, on: boolean) =>
    setEvents(on ? [...events, event] : events.filter((e) => e !== event));

  return (
    <div className="flow">
      <FileDrop
        accept=".json,application/json"
        label="Choisissez le fichier exporté"
        pending={pending && !loaded && 'Comparaison en cours'}
        onFile={open}
      />
      <FormError>
        {failure?.error} {failure?.link && <Link href={failure.link}>Ouvrir ce réglage</Link>}
      </FormError>
      {loaded && (
        <>
          {loaded.from !== app && (
            <p className="notice">Ce fichier vient d&apos;une autre app : {loaded.from}.</p>
          )}
          <Table label="Différences">
            <thead>
              <tr>
                <th>À importer</th>
                <th>Par rapport à ici</th>
                <th>Ce qui change</th>
              </tr>
            </thead>
            <tbody>
              {loaded.messages.map(({ event, state, changes }) => (
                <tr key={event}>
                  <td>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={events.includes(event)}
                        disabled={state === 'same'}
                        onChange={(e) => toggle(event, e.target.checked)}
                      />
                      {event}
                    </label>
                  </td>
                  <td>
                    <span className={states[state].badge}>{states[state].label}</span>
                  </td>
                  <td>{changes.join(', ')}</td>
                </tr>
              ))}
              <tr>
                <td>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={style}
                      disabled={!loaded.style}
                      onChange={(e) => setStyle(e.target.checked)}
                    />
                    Habillage des emails
                  </label>
                </td>
                <td>
                  <span className={states[loaded.style ? 'changed' : 'same'].badge}>
                    {states[loaded.style ? 'changed' : 'same'].label}
                  </span>
                </td>
                <td>{loaded.style && 'logo, couleur ou pied de page'}</td>
              </tr>
            </tbody>
          </Table>
          {loaded.others.length > 0 && (
            <p className="hint">
              Ces messages d&apos;ici ne sont pas dans le fichier, et restent tels quels :{' '}
              {loaded.others.join(', ')}.
            </p>
          )}
          <div className="submit">
            <button
              type="button"
              disabled={pending || (!events.length && !style)}
              onClick={() => load(loaded)}
            >
              Importer {events.length > 0 && plural(events.length, 'message', 'messages')}
              {events.length > 0 && style && ' et '}
              {style && "l'habillage"}
            </button>
          </div>
        </>
      )}
      <p role="status">{done}</p>
    </div>
  );
}
