'use client';

import { useState, useTransition } from 'react';
import { FormError, keepValues } from '@/components/form';
import { MessagePreview } from '@/components/message-preview';
import { Panel } from '@/components/page';
import { saveStyle } from '@/lib/message-actions';
import type { AppDetails, Style } from '@/lib/types';
import { usePreview } from '@/lib/use-preview';
import { LogoField } from './logo-field';
import { SAMPLE, toBase64 } from './sample';
import { StyleFields } from './style-fields';

const MAX_LOGO = 100_000; // la même limite que l'API

interface Props {
  app: string;
  sender: string;
  style: AppDetails['style'];
}

export function StyleEditor({ app, sender, style: { logo: hasLogo, ...saved } }: Props) {
  const [style, setStyle] = useState<Style>(saved);
  // Le nouveau logo, null pour retirer celui en place, undefined pour le garder.
  const [logo, setLogo] = useState<string | null>();
  const [error, setError] = useState<string>();
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();

  const draft = {
    color: style.color,
    footer: style.footer,
    siteUrl: style.siteUrl?.trim() || null,
    replyTo: style.replyTo?.trim() || null,
    ...(logo !== undefined && { logo }),
  };
  // Une adresse en cours de frappe n'est pas encore valable, et ne change pas l'aperçu.
  const { preview, error: previewError } = usePreview(app, {
    ...SAMPLE,
    style: { ...draft, siteUrl: null, replyTo: null },
  });
  const shown = logo === undefined ? hasLogo : logo !== null;

  function change(part: Partial<Style>) {
    setStyle({ ...style, ...part });
    setDone(false);
  }

  async function drop(file: File) {
    setDone(false);
    if (file.size > MAX_LOGO) {
      setError('Le logo pèse 100 Ko au plus : il part avec chaque email.');
      return;
    }
    setError(undefined);
    setLogo(await toBase64(file));
  }

  function save() {
    startTransition(async () => {
      const result = await saveStyle(app, draft);
      setError(result.ok ? undefined : result.error);
      setDone(result.ok);
      if (result.ok) setLogo(undefined);
    });
  }

  return (
    <div className="editor">
      <Panel
        title="Habillage des emails"
        description="Il s'applique aux messages écrits en texte simple. Ceux en HTML partent tels quels."
      >
        <form action={save} onReset={keepValues} className="form">
          <LogoField shown={shown} onFile={drop} onRemove={() => setLogo(null)} />
          <StyleFields style={style} onChange={change} />
          <FormError>{error}</FormError>
          <div className="submit">
            <button type="submit" disabled={pending}>
              Enregistrer
            </button>
            <span role="status">{done && !pending && 'Enregistré.'}</span>
          </div>
        </form>
      </Panel>
      <Panel title="Aperçu">
        {preview && <MessagePreview {...preview} sender={sender} />}
        <FormError>{previewError}</FormError>
      </Panel>
    </div>
  );
}
