'use client';

import { useState } from 'react';
import { CopyBlock } from '@/components/copy-block';
import { TextArea } from '@/components/form';
import { exchangeCommands, GROUP, OBJECT_ID, readList } from '@/lib/microsoft';
import type { Microsoft } from '@/lib/types';

/** Les adresses déjà données aux apps. Un domaine entier ne dit pas quelles boîtes ouvrir. */
const suggested = ({ apps }: Microsoft) =>
  [...new Set(apps.flatMap(({ senders }) => senders))].filter((sender) => !sender.startsWith('@'));

/** N'ouvrir que certaines boîtes, par un groupe dans Exchange. */
export function ChosenMailboxes({ microsoft }: { microsoft: Microsoft }) {
  const { clientId, objectId, everywhere } = microsoft.link!;
  const [mailboxes, setMailboxes] = useState(() => suggested(microsoft).join('\n'));

  return (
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
  );
}
