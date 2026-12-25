'use client';

import { CircleCheck } from 'lucide-react';
import { useRef, useState, useTransition } from 'react';
import { Step } from '@/components/assistant-step';
import { type KeySource, removeFirebaseKey, saveFirebaseKey } from '@/lib/push-actions';
import { KeyForm, type KeyState } from './key-form';
import { KeyOrigin } from './key-origin';
import { RemoveKey } from './remove-key';
import type { StepProps } from './step';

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
