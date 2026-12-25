'use client';

import { Building2, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { Choice, Todo } from '@/components/assistant-choice';
import { ExternalButton, Step } from '@/components/assistant-step';
import { CopyBlock } from '@/components/copy-block';
import { TextArea } from '@/components/form';
import { ENTRA_URL, exchangeCommands, GROUP, OBJECT_ID, readList } from '@/lib/microsoft';
import type { Microsoft } from '@/lib/types';

interface Props {
  microsoft: Microsoft;
  onBack: () => void;
  onNext: () => void;
}

/** Les adresses déjà données aux apps. Un domaine entier ne dit pas quelles boîtes ouvrir. */
const suggested = ({ apps }: Microsoft) =>
  [...new Set(apps.flatMap(({ senders }) => senders))].filter((sender) => !sender.startsWith('@'));

export function MailboxesStep({ microsoft, onBack, onNext }: Props) {
  const { clientId, objectId, everywhere, testedAt } = microsoft.link!;
  const [all, setAll] = useState(everywhere);
  const [mailboxes, setMailboxes] = useState(() => suggested(microsoft).join('\n'));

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
        <section>
          {everywhere && (
            <div className="notice">
              <p>
                Aujourd&apos;hui, le service peut écrire depuis toutes les boîtes. Retirez d&apos;abord
                Mail.Send des autorisations d&apos;API de l&apos;inscription : sinon, ces commandes ne
                limitent rien.
              </p>
            </div>
          )}
          <TextArea
            id="mailboxes"
            label="Boîtes à ouvrir, une par ligne"
            hint="Les commandes ci-dessous les reprennent."
            placeholder="support@entreprise.fr"
            rows={3}
            value={mailboxes}
            onChange={(e) => setMailboxes(e.target.value)}
            autoCapitalize="none"
            spellCheck={false}
          />
          <h4>Collez ces commandes dans PowerShell</h4>
          <p>
            Avec un compte administrateur d&apos;Exchange. Elles créent un groupe, dont les membres
            sont les seules boîtes ouvertes.
          </p>
          <CopyBlock
            label="Commandes Exchange"
            text={exchangeCommands({ clientId, objectId }, readList(mailboxes))}
          />
          {!objectId && (
            <p>
              Remplacez <code>{OBJECT_ID}</code> par l&apos;ID d&apos;objet du service, affiché dans
              les Applications d&apos;entreprise de Microsoft Entra.
            </p>
          )}
          <p>
            Pour ouvrir une autre boîte plus tard, ajoutez-la au groupe <code>{GROUP}</code>.
          </p>
        </section>
      )}
    </Step>
  );
}
