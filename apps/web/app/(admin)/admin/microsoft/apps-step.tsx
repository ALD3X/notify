'use client';

import { Step } from '@/components/assistant-step';
import { CopyBlock } from '@/components/copy-block';
import { Link } from '@/components/link';
import type { Microsoft } from '@/lib/types';

const CODE = `await notify({
  event: 'devis.envoye',
  userId: client.id,
  email: client.email,
  from: session.user.email, // la personne connectée
  idempotencyKey: \`devis\${devis.id}:envoye\`,
});`;

interface Props {
  microsoft: Microsoft;
  onBack: () => void;
  onNext: () => void;
}

export function AppsStep({ microsoft: { apps, dryRun }, onBack, onNext }: Props) {
  return (
    <Step
      title="Ouvrez des adresses à vos apps"
      intro="Une app n'écrit que depuis les adresses que vous lui ouvrez, une par une ou par domaine."
      onBack={onBack}
      onSubmit={onNext}
      submit="Terminer"
    >
      <ul className="keys">
        {apps.map(({ id, senders }) => (
          <li key={id}>
            <div>
              <strong>{id}</strong>
              <p>{senders.join(', ') || 'Aucune adresse ouverte'}</p>
            </div>
            <Link
              href={`/apps/${encodeURIComponent(id)}/settings#microsoft`}
              className="button secondary"
            >
              {senders.length ? 'Modifier' : 'Ouvrir des adresses'}{' '}
              <span className="hidden">
                {senders.length ? 'les adresses de' : 'à'} {id}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <section>
        <h4>Pour écrire au nom d&apos;une personne</h4>
        <p>
          Votre app donne son adresse avec <code>from</code>. Elle la prend dans la session, côté
          serveur : le navigateur pourrait en envoyer une autre.
        </p>
        <CopyBlock label="Code à mettre dans l'app" text={CODE} />
      </section>
      {dryRun && (
        <div className="notice">
          <p>
            Le service tourne en simulation : l&apos;essai est vraiment parti, mais pas les emails de
            vos apps. Mettez <code>DRY_RUN=false</code> et redémarrez l&apos;API.
          </p>
        </div>
      )}
    </Step>
  );
}
