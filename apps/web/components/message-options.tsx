import { Check, Field } from '@/components/form';
import { GroupFields } from '@/components/group-fields';
import type { Draft } from '@/components/message-draft';
import type { Hours } from '@/lib/types';

interface Props {
  form: Draft;
  onChange: (part: Partial<Draft>) => void;
  hours: Hours | null;
  canUnsubscribe: boolean;
}

/** Ce qui vaut pour tous les canaux : le lien, le refus, le regroupement et les horaires. */
export function MessageOptions({ form, onChange, hours, canUnsubscribe }: Props) {
  return (
    <>
      <Field
        id="link"
        label="Page à ouvrir (facultatif)"
        hint="Quand la personne touche la notification ou le bouton de l'email. Une page de votre site, ou une adresse complète."
        placeholder="/commandes/{{numero}}"
        maxLength={1000}
        value={form.link}
        onChange={(e) => onChange({ link: e.target.value })}
        autoComplete="off"
        spellCheck={false}
      />
      <Check
        id="optional"
        label="Les personnes peuvent refuser ce message"
        hint="À cocher pour une promotion ou un rappel, pas pour une confirmation de commande."
        checked={form.optional}
        onChange={(e) => onChange({ optional: e.target.checked })}
      />
      {form.optional && (
        <Field
          id="label"
          label="Nom affiché aux personnes"
          hint={
            canUnsubscribe
              ? "Un lien pour se désinscrire s'ajoute au bas de l'email."
              : "Le service n'a pas d'adresse publique (PUBLIC_URL) : l'email part sans lien pour se désinscrire."
          }
          placeholder="Promotions et nouveautés"
          maxLength={60}
          value={form.label}
          onChange={(e) => onChange({ label: e.target.value })}
          autoComplete="off"
          required
        />
      )}
      <GroupFields form={form} onChange={onChange} />
      {hours && (
        <Check
          id="anytime"
          label="Envoyer à toute heure"
          hint={`À cocher pour un message urgent, comme un code de connexion. Sinon, il part entre ${hours.from} et ${hours.to}.`}
          checked={form.anytime}
          onChange={(e) => onChange({ anytime: e.target.checked })}
        />
      )}
    </>
  );
}
