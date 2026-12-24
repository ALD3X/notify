'use client';

import { Upload } from 'lucide-react';
import { useRef, useState, useTransition } from 'react';
import { FormError } from '@/components/form';
import {
  type FirebaseKeyState,
  removeFirebaseKey,
  saveFirebaseKey,
} from '@/lib/app-actions';

const MAX_SIZE = 20_000; // une vraie clé fait environ 2 Ko

interface Props {
  app: string;
  /** Une clé est en place. */
  linked: boolean;
  /** Elle a été déposée ici, et non lue dans un fichier du serveur. */
  removable: boolean;
}

export function FirebaseKey({ app, linked, removable }: Props) {
  const [state, setState] = useState<FirebaseKeyState>({});
  const [over, setOver] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [pending, startTransition] = useTransition();
  // Gardé le temps de confirmer un changement de projet, puis oublié.
  const json = useRef('');

  function save(replaceProject: boolean) {
    startTransition(async () => {
      const next = await saveFirebaseKey(app, json.current, replaceProject);
      if (!next.confirm) json.current = '';
      setState(next);
    });
  }

  async function read(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > MAX_SIZE) {
      setState({ error: 'Ce fichier est trop gros pour être une clé Firebase.' });
    } else {
      json.current = await file.text();
      save(false);
    }
    input.value = ''; // le même fichier peut être déposé une seconde fois
  }

  function remove() {
    startTransition(async () => {
      setState(await removeFirebaseKey(app));
      setRemoving(false);
    });
  }

  if (state.confirm) {
    return (
      <div className="notice" role="alert">
        <p>{state.confirm}</p>
        <div className="confirm">
          <button
            type="button"
            className="danger"
            disabled={pending}
            onClick={() => save(true)}
          >
            Changer de projet
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              json.current = '';
              setState({});
            }}
          >
            Annuler
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="form">
      {/* Le champ couvre toute la zone : le navigateur gère le clic et le dépôt. */}
      <label className="drop" data-over={over}>
        <input
          type="file"
          accept=".json,application/json"
          disabled={pending}
          onChange={(e) => read(e.currentTarget)}
          onDragEnter={() => setOver(true)}
          onDragLeave={() => setOver(false)}
          onDrop={() => setOver(false)}
        />
        <Upload aria-hidden />
        <strong>{linked ? 'Remplacer la clé' : 'Déposer la clé'}</strong>
        <span>Glissez le fichier .json ici, ou cliquez pour le choisir.</span>
      </label>
      <FormError>{state.error}</FormError>
      <p role="status">
        {pending && !removing && 'Vérification auprès de Google…'}
        {!pending && state.saved && state.message}
      </p>

      {removable &&
        (removing ? (
          <div className="confirm">
            <p>Les push de cette app échoueront tout de suite.</p>
            <button type="button" className="danger" disabled={pending} onClick={remove}>
              Retirer la clé
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setRemoving(false)}
            >
              Annuler
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="secondary"
            disabled={pending}
            onClick={() => {
              setState({});
              setRemoving(true);
            }}
          >
            Retirer la clé
          </button>
        ))}
    </div>
  );
}
