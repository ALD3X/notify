import type { ReactNode } from 'react';
import { Todo } from '@/components/assistant-choice';
import { ExternalButton } from '@/components/assistant-step';

interface Props {
  /** Le bundle ID de l'app iPhone. */
  bundle: string;
  /** Le bouton qui ouvre Cloud Messaging. */
  messaging: ReactNode;
}

/** La clé APNs, qu'Apple ne donne que sur son site. */
export function AppleKey({ bundle, messaging }: Props) {
  return (
    <section>
      <h4>Clé APNs, pour l&apos;iPhone</h4>
      <ol className="todo">
        <Todo
          title="Créez-la chez Apple, ou reprenez la vôtre"
          action={
            <ExternalButton href="https://developer.apple.com/account/resources/authkeys/list">
              Ouvrir Apple
            </ExternalButton>
          }
        >
          <p>
            Un fichier <code>.p8</code>, qui peut servir à toutes vos apps. Il doit
            couvrir la production.
          </p>
        </Todo>
        <Todo title="Importez-la dans Firebase" action={messaging}>
          <p>
            Dans «&nbsp;Configuration de l&apos;application iOS&nbsp;», choisissez{' '}
            <code>{bundle}</code>, puis «&nbsp;Clé d&apos;authentification APNs&nbsp;».
          </p>
        </Todo>
      </ol>
    </section>
  );
}
