'use client';

import { Building2, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { Choice, Todo } from '@/components/assistant-choice';
import { ExternalButton, Step } from '@/components/assistant-step';
import { ENTRA_URL } from '@/lib/microsoft';
import type { Microsoft } from '@/lib/types';
import { ChosenMailboxes } from './chosen-mailboxes';

interface Props {
  microsoft: Microsoft;
  onBack: () => void;
  onNext: () => void;
}

export function MailboxesStep({ microsoft, onBack, onNext }: Props) {
  const { everywhere, testedAt } = microsoft.link!;
  const [all, setAll] = useState(everywhere);

  return (
    <Step
      title="Choisissez les boîtes ouvertes au service"
      intro={`${testedAt ? '' : "L'inscription ne donne encore aucun droit. "}Vous décidez ici d'où le service peut écrire. Il ne pourra jamais lire une boîte.`}
      onBack={onBack}
      onSubmit={onNext}
      submit="C'est fait"
    >
      <div className="choices" role="radiogroup" aria-label="Boîtes ouvertes au service">
        <Choice
          group="scope"
          icon={UsersRound}
          name="Certaines boîtes"
          description="Recommandé. Les adresses partagées et les personnes que vous choisissez."
          checked={!all}
          onChange={() => setAll(false)}
        />
        <Choice
          group="scope"
          icon={Building2}
          name="Toutes les boîtes"
          description="Plus rapide. Mais un secret volé permettrait d'écrire au nom de n'importe qui."
          checked={all}
          onChange={() => setAll(true)}
        />
      </div>

      {all ? (
        <ol className="todo">
          <Todo
            title="Ouvrez les autorisations d'API de l'inscription"
            action={<ExternalButton href={ENTRA_URL}>Ouvrir Microsoft Entra</ExternalButton>}
          />
          <Todo title="Ajoutez l'autorisation Mail.Send">
            <p>Choisissez Microsoft Graph, puis Autorisations d&apos;application.</p>
          </Todo>
          <Todo title="Accordez le consentement administrateur">
            <p>Le bouton est au-dessus de la liste. Sans lui, l&apos;autorisation reste sans effet.</p>
          </Todo>
        </ol>
      ) : (
        <ChosenMailboxes microsoft={microsoft} />
      )}
    </Step>
  );
}
