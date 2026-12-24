import type { ReactNode } from 'react';
import { Panel } from '@/components/page';
import { formatCount } from '@/lib/format';
import { findApp } from '@/lib/push';
import type { AppDetails } from '@/lib/types';
import { ConfigFile } from './config-file';
import { KeyOrigin } from './key-origin';
import { PushAssistant } from './push-assistant';

/** Où en sont les push de l'app, et l'assistant pour les configurer. */
export function PushPanel({ app }: { app: AppDetails }) {
  const { firebase, rights } = app;
  const web = findApp(firebase, 'web');
  const android = findApp(firebase, 'android');
  const ios = findApp(firebase, 'ios');

  return (
    <Panel
      title="Push"
      description={
        firebase
          ? undefined
          : rights.write
            ? `L'assistant relie ${app.id} à Firebase, étape par étape. Tant que ce n'est pas fait, aucun push ne part.`
            : `${app.id} n'est pas reliée à Firebase : aucun push ne part.`
      }
    >
      {firebase && (
        <dl className="facts">
          <Fact name="Projet Firebase">
            <strong>{firebase.project}</strong>
            <KeyOrigin app={app} />
          </Fact>
          {web && (
            <Fact name="Navigateur">
              {firebase.webPushKey ? (
                <span className="badge success">Prêt</span>
              ) : (
                <span className="badge warning">Clé Web Push à ajouter</span>
              )}
            </Fact>
          )}
          {android && (
            <Fact name="Android" action={<ConfigFile app={android} />}>
              {android.identifier}
            </Fact>
          )}
          {ios && (
            <Fact name="iPhone" action={<ConfigFile app={ios} />}>
              {ios.identifier}
            </Fact>
          )}
          <Fact name="Appareils enregistrés">{formatCount(app.devices)}</Fact>
        </dl>
      )}
      {rights.write && <PushAssistant app={app} />}
    </Panel>
  );
}

interface FactProps {
  name: string;
  children: ReactNode;
  action?: ReactNode;
}

function Fact({ name, children, action }: FactProps) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>
        <div>{children}</div>
        {action}
      </dd>
    </div>
  );
}
