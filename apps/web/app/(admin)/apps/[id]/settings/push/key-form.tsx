'use client';

import { Todo } from '@/components/assistant-choice';
import { ExternalButton } from '@/components/assistant-step';
import { FileDrop } from '@/components/file-drop';
import { FormError } from '@/components/form';
import { KEYS_URL } from '@/lib/push';
import type { KeySource } from '@/lib/push-actions';
import type { AppDetails } from '@/lib/types';

const MAX_SIZE = 20_000;
 // une vraie clé fait environ 2 Ko

export interface KeyState {
  error?: string;
  /** Le projet change : la question à poser avant. */
  confirm?: string;
  unverified?: boolean;
}

interface KeyFormProps {
  app: AppDetails;
  pending: boolean;
  error?: string;
  onKey: (key: KeySource) => void;
  onError: (error: string) => void;
}

export function KeyForm({ app, pending, error, onKey, onError }: KeyFormProps) {
  const others = app.otherProjects.filter((o) => o.project !== app.firebase?.project);

  async function read(file: File) {
    if (file.size > MAX_SIZE) onError('Ce fichier est trop gros pour être une clé Firebase.');
    else onKey({ json: await file.text() });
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
          <FileDrop
            accept=".json,application/json"
            label="Choisissez le fichier .json"
            pending={pending && 'Vérification auprès de Google…'}
            onFile={read}
          />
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
