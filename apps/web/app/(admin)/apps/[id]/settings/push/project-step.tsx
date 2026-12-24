'use client';

import { CircleCheck, LoaderCircle, Upload } from 'lucide-react';
import { useRef, useState, useTransition } from 'react';
import { FormError } from '@/components/form';
import { KEYS_URL } from '@/lib/push';
import { type KeySource, removeFirebaseKey, saveFirebaseKey } from '@/lib/push-actions';
import type { AppDetails } from '@/lib/types';
import { KeyOrigin } from './key-origin';
import { ExternalButton, Step, type StepProps, Todo } from './step';

const MAX_SIZE = 20_000; // une vraie clé fait environ 2 Ko

interface KeyState {
  error?: string;
  /** Le projet change : la question à poser avant. */
  confirm?: string;
  unverified?: boolean;
}

export function ProjectStep({ app, onNext }: StepProps) {
  const { firebase } = app;
  const [state, setState] = useState<KeyState>({});
  const [pending, startTransition] = useTransition();
  // Gardée le temps de confirmer un changement de projet, puis oubliée.
  const source = useRef<KeySource>(null);

  function save(key: KeySource, replaceProject = false) {
    source.current = key;
    startTransition(async () => {
      const res = await saveFirebaseKey(app.id, key, replaceProject);
      if (!res.ok && res.status === 409) return setState({ confirm: res.error });
      source.current = null;
      setState(res.ok ? { unverified: !res.data.verified } : { error: res.error });
    });
  }

  function remove() {
    startTransition(async () => {
      const res = await removeFirebaseKey(app.id);
      setState(res.ok ? {} : { error: res.error });
    });
  }

  function cancel() {
    source.current = null;
    setState({});
  }

  const keyForm = (
    <KeyForm
      app={app}
      pending={pending}
      error={state.error}
      onKey={save}
      onError={(error) => setState({ error })}
    />
  );

  return (
    <Step
      title={firebase ? 'Projet Firebase relié' : `Reliez ${app.id} à Firebase`}
      intro={
        firebase
          ? undefined
          : "Firebase, de Google, livre les push. Il faut une clé pour l'utiliser, à récupérer une seule fois."
      }
      onSubmit={onNext}
      disabled={!firebase || Boolean(state.confirm)}
      pending={pending && Boolean(firebase)}
    >
      {state.confirm ? (
        <div className="notice" role="alert">
          <p>{state.confirm}</p>
          <div className="confirm">
            <button
              type="button"
              className="danger"
              disabled={pending}
              onClick={() => save(source.current!, true)}
            >
              Changer de projet
            </button>
            <button type="button" className="secondary" onClick={cancel}>
              Annuler
            </button>
          </div>
        </div>
      ) : firebase ? (
        <>
          <div className="linked" role="status">
            <CircleCheck aria-hidden />
            <div>
              <strong>{firebase.project}</strong>
              <KeyOrigin app={app} />
            </div>
          </div>
          {state.unverified && (
            <p className="notice">
              Google n&apos;a pas pu être joint pour vérifier cette clé. Elle est enregistrée,
              et sera vérifiée à l&apos;étape suivante.
            </p>
          )}
          {/* Une nouvelle clé referme ce volet. */}
          <details className="more" key={firebase.keyId}>
            <summary>Changer de clé ou de projet</summary>
            {keyForm}
            {firebase.addedAt && app.rights.delete && <RemoveKey pending={pending} onRemove={remove} />}
          </details>
        </>
      ) : (
        keyForm
      )}
    </Step>
  );
}

interface KeyFormProps {
  app: AppDetails;
  pending: boolean;
  error?: string;
  onKey: (key: KeySource) => void;
  onError: (error: string) => void;
}

function KeyForm({ app, pending, error, onKey, onError }: KeyFormProps) {
  const [over, setOver] = useState(false);
  const others = app.otherProjects.filter((o) => o.project !== app.firebase?.project);

  async function read(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > MAX_SIZE) onError('Ce fichier est trop gros pour être une clé Firebase.');
    else onKey({ json: await file.text() });
    input.value = ''; // le même fichier peut être déposé une seconde fois
  }

  return (
    <>
      <ol className="todo">
        <Todo
          title="Ouvrez la page des clés"
          action={<ExternalButton href={KEYS_URL}>Ouvrir Firebase</ExternalButton>}
        >
          <p>Choisissez un projet, ou créez-en un.</p>
        </Todo>
        <Todo title="Cliquez sur «&nbsp;Générer une clé privée&nbsp;»">
          <p>Un fichier .json se télécharge.</p>
        </Todo>
        <Todo title="Déposez ce fichier">
          <p>Il est vérifié, puis chiffré. Plus personne ne peut le relire.</p>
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
            {pending ? <LoaderCircle className="spin" aria-hidden /> : <Upload aria-hidden />}
            <strong role="status">
              {pending ? 'Vérification auprès de Google…' : 'Choisissez le fichier .json'}
            </strong>
            <span>{pending ? 'Quelques secondes' : 'ou glissez-le ici'}</span>
          </label>
          <FormError>{error}</FormError>
        </Todo>
      </ol>

      {others.length > 0 && (
        <section className="reuse">
          <h4>Ou utilisez le projet d&apos;une autre app</h4>
          <p>
            Rien à télécharger. Google le déconseille si Firebase vous sert à autre chose
            qu&apos;aux push.
          </p>
          <ul className="keys">
            {others.map(({ project, apps }) => (
              <li key={project}>
                <div>
                  <strong>{project}</strong>
                  <p>Utilisé par {apps.join(', ')}</p>
                </div>
                <button
                  type="button"
                  className="secondary"
                  disabled={pending}
                  aria-label={`Utiliser ${project}`}
                  onClick={() => onKey({ from: apps[0] })}
                >
                  Utiliser
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function RemoveKey({ pending, onRemove }: { pending: boolean; onRemove: () => void }) {
  const [asked, setAsked] = useState(false);
  if (!asked) {
    return (
      <button type="button" className="danger" onClick={() => setAsked(true)}>
        Retirer la clé
      </button>
    );
  }
  return (
    <div className="confirm">
      <p>Les push de cette app échoueront tout de suite.</p>
      <button type="button" className="danger" disabled={pending} onClick={onRemove}>
        Retirer la clé
      </button>
      <button type="button" className="secondary" onClick={() => setAsked(false)}>
        Annuler
      </button>
    </div>
  );
}
