import type { Content } from '@/lib/types';
import { escapeHtml, fillVariables } from '@/lib/variables';

interface Props {
  email: Content | null;
  push: Content | null;
  link: string | null;
  sender: string;
  values: Record<string, string>;
}

// Sans style dans l'email, la plupart des messageries utilisent un texte comme celui-ci.
const BASE_STYLE = '<style>body{margin:16px;font:14px/1.5 Arial,sans-serif}</style>';

export function MessagePreview({ email, push, link, sender, values }: Props) {
  // Comme dans l'API : les valeurs sont échappées dans le HTML, pas dans les titres.
  const escaped = Object.fromEntries(
    Object.entries(values).map(([name, value]) => [name, escapeHtml(value)]),
  );
  return (
    <div className="previews">
      {email && (
        <article className="preview-email">
          <header>
            <p>{sender}</p>
            <h3>{fillVariables(email.title, values) || 'Objet'}</h3>
          </header>
          {/* sandbox vide : aucun script du message ne s'exécute dans le dashboard. */}
          <iframe
            title="Aperçu de l'email"
            sandbox=""
            srcDoc={BASE_STYLE + fillVariables(email.body, escaped)}
          />
        </article>
      )}
      {push && (
        <article className="preview-push">
          <h3>{fillVariables(push.title, values) || 'Titre'}</h3>
          <p>{fillVariables(push.body, values) || 'Texte'}</p>
          {link && <p className="hint">Ouvre {fillVariables(link, values)}</p>}
        </article>
      )}
      {!email && !push && <p>Activez au moins un canal.</p>}
    </div>
  );
}
