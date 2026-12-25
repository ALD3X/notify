'use client';

import { Step } from '@/components/assistant-step';
import { findApp } from '@/lib/push';
import { ConfigFile } from './config-file';
import { PushTest } from './push-test';
import type { StepProps } from './step';

export function AppStep({ app, onBack, onNext }: StepProps) {
  const firebase = app.firebase!;
  const web = findApp(firebase, 'web');
  const android = findApp(firebase, 'android');
  const ios = findApp(firebase, 'ios');
  const canTest = web && firebase.webPushKey;

  return (
    <Step
      title={canTest ? 'Envoyez-vous un push' : `Branchez ${app.id}`}
      intro={
        canTest
          ? "Un vrai push part vers ce navigateur. S'il demande l'autorisation, acceptez."
          : undefined
      }
      onBack={onBack}
      onSubmit={onNext}
      submit="Terminer"
      secondary={Boolean(canTest)}
    >
      {canTest && (
        <PushTest app={app.id} config={JSON.parse(web.config)} vapidKey={firebase.webPushKey!} />
      )}
      <section>
        {canTest && <h4>Il reste à faire</h4>}
        <ul className="keys">
          {web && (
            <li>
              <div>
                <strong>Site web</strong>
                <p>
                  {firebase.webPushKey ? (
                    <>
                      Votre serveur lui donne ces réglages avec <code>webPushConfig()</code>.
                      Le code est dans le README, «&nbsp;Brancher une app&nbsp;».
                    </>
                  ) : (
                    "Il manque la clé Web Push, à l'étape précédente."
                  )}
                </p>
              </div>
            </li>
          )}
          {android && (
            <li>
              <div>
                <strong>App Android</strong>
                <p>
                  Placez ce fichier dans le dossier <code>app/</code> du projet.
                </p>
              </div>
              <ConfigFile app={android} />
            </li>
          )}
          {ios && (
            <li>
              <div>
                <strong>App iPhone et iPad</strong>
                <p>
                  Ajoutez ce fichier à la racine du projet Xcode, et la capacité Push
                  Notifications.
                </p>
              </div>
              <ConfigFile app={ios} />
            </li>
          )}
          {app.dryRun && (
            <li>
              <div>
                <strong>Sortir de la simulation</strong>
                <p>
                  L&apos;essai part vraiment, mais pas les messages de vos apps. Mettez{' '}
                  <code>DRY_RUN=false</code> et redémarrez l&apos;API.
                </p>
              </div>
            </li>
          )}
        </ul>
        {(android || ios) && (
          <p className="hint">
            Pour essayer sur un téléphone, ouvrez un message dans l&apos;onglet Messages et
            envoyez un test à l&apos;utilisateur connecté dessus.
          </p>
        )}
      </section>
    </Step>
  );
}
