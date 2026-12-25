'use client';

import { useEffect, useRef } from 'react';
import { CopyBlock } from './copy-block';

/** Montrés une seule fois : la base n'en garde que l'empreinte. */
export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return (
    <div className="recovery">
      <h2 ref={title} tabIndex={-1}>
        Gardez ces codes de secours
      </h2>
      <p>
        Si vous perdez votre téléphone, chacun ouvre le dashboard une fois. Rangez-les dans votre
        gestionnaire de mots de passe : ils ne s&apos;afficheront plus.
      </p>
      <CopyBlock label="Codes de secours" text={codes.join('\n')} />
      <button type="button" onClick={onDone}>
        Je les ai gardés
      </button>
    </div>
  );
}
