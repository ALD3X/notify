'use client';

import { useState, useTransition } from 'react';
import { FileDrop } from '@/components/file-drop';
import { Field, FormError, keepValues, TextArea } from '@/components/form';
import { MessagePreview } from '@/components/message-preview';
import { Panel } from '@/components/page';
import { saveStyle } from '@/lib/message-actions';
import type { AppDetails, PreviewInput, Style } from '@/lib/types';
import { usePreview } from '@/lib/use-preview';

const MAX_LOGO = 100_000; // la même limite que l'API

const SAMPLE: Omit<PreviewInput, 'style'> = {
  email: {
    title: 'Un exemple de message',
    body: 'Bonjour {{prenom}},\n\nVoici à quoi ressemblent les emails de cette app, écrits en **texte simple**.\n\n- Le logo est en haut\n- Le pied de page est en bas',
    format: 'text',
    button: 'Un bouton',
  },
  push: null,
  inbox: null,
  link: 'https://exemple.fr',
  label: null,
  data: { prenom: 'Camille' },
};

/** Le fichier en base64, sans le préfixe data:. */
const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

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
          <div className="field">
            <span className="label">Logo</span>
            <FileDrop
              accept="image/png,image/jpeg"
              label={shown ? 'Remplacer le logo' : 'Choisissez un logo'}
              onFile={drop}
            />
            <p>PNG ou JPEG, 100 Ko au plus. Il s&apos;affiche sur 200 pixels de large au plus.</p>
          </div>
          {shown && (
            <button type="button" className="secondary" onClick={() => setLogo(null)}>
              Retirer le logo
            </button>
          )}
          <Field
            id="color"
            label="Couleur"
            hint="Celle des boutons et du trait en haut de l'email."
            type="color"
            value={style.color}
            onChange={(e) => change({ color: e.target.value })}
          />
          <TextArea
            id="footer"
            label="Pied de page (facultatif)"
            hint="Du texte simple, avec des liens si besoin : [Nous écrire](mailto:aide@boutique.fr)."
            className="prose"
            rows={3}
            maxLength={2000}
            value={style.footer}
            onChange={(e) => change({ footer: e.target.value })}
          />
          <Field
            id="siteUrl"
            label="Adresse du site (facultatif)"
            hint="Pour qu'un lien comme /commandes/42 s'ouvre depuis un email."
            type="url"
            placeholder="https://boutique.fr"
            value={style.siteUrl ?? ''}
            onChange={(e) => change({ siteUrl: e.target.value })}
          />
          <Field
            id="replyTo"
            label="Adresse de réponse (facultatif)"
            hint="Reçoit les réponses des clients. Sans elle, elles vont à l'expéditeur."
            type="email"
            placeholder="aide@boutique.fr"
            value={style.replyTo ?? ''}
            onChange={(e) => change({ replyTo: e.target.value })}
          />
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
