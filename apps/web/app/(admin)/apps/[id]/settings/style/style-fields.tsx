import { Field, TextArea } from '@/components/form';
import type { Style } from '@/lib/types';

interface Props {
  style: Style;
  onChange: (part: Partial<Style>) => void;
}

export function StyleFields({ style, onChange }: Props) {
  return (
    <>
      <Field
        id="color"
        label="Couleur"
        hint="Celle des boutons et du trait en haut de l'email."
        type="color"
        value={style.color}
        onChange={(e) => onChange({ color: e.target.value })}
      />
      <TextArea
        id="footer"
        label="Pied de page (facultatif)"
        hint="Du texte simple, avec des liens si besoin : [Nous écrire](mailto:aide@boutique.fr)."
        className="prose"
        rows={3}
        maxLength={2000}
        value={style.footer}
        onChange={(e) => onChange({ footer: e.target.value })}
      />
      <Field
        id="siteUrl"
        label="Adresse du site (facultatif)"
        hint="Pour qu'un lien comme /commandes/42 s'ouvre depuis un email."
        type="url"
        placeholder="https://boutique.fr"
        value={style.siteUrl ?? ''}
        onChange={(e) => onChange({ siteUrl: e.target.value })}
      />
      <Field
        id="replyTo"
        label="Adresse de réponse (facultatif)"
        hint="Reçoit les réponses des clients. Sans elle, elles vont à l'expéditeur."
        type="email"
        placeholder="aide@boutique.fr"
        value={style.replyTo ?? ''}
        onChange={(e) => onChange({ replyTo: e.target.value })}
      />
    </>
  );
}
