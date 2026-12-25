import type { Preview } from '@/lib/types';

// Sans style dans l'email, la plupart des messageries utilisent un texte comme celui-ci.
const BASE_STYLE = '<style>body{margin:16px;font:14px/1.5 Arial,sans-serif}</style>';

/** Une variable sans valeur se retrouve encodée dans le lien : ici, elle se lit mieux. */
function readable(link: string) {
  try {
    return decodeURI(link);
  } catch {
    return link;
  }
}

/** Ce que la personne recevra. */
export function MessagePreview({ email, push, inbox, sender }: Preview & { sender: string }) {
  return (
    <div className="previews">
      {email && (
        <article className="preview-email">
          <header>
            <p>{sender}</p>
            <h3>{email.title || 'Objet'}</h3>
          </header>
          {/* sandbox vide : aucun script du message ne s'exécute dans le dashboard. */}
          <iframe
            title="Aperçu de l'email"
            sandbox=""
            srcDoc={/^\s*<!doctype/i.test(email.html) ? email.html : BASE_STYLE + email.html}
          />
          <details>
            <summary>Version texte</summary>
            <pre>{email.text}</pre>
          </details>
        </article>
      )}
      {[push, inbox].map(
        (content, i) =>
          content && (
            <article key={i} className="preview-push">
              <small>{i ? 'Dans la cloche' : 'Push'}</small>
              <h3>{content.title || 'Titre'}</h3>
              <p>{content.body || 'Texte'}</p>
              {content.link && <p className="hint">Ouvre {readable(content.link)}</p>}
            </article>
          ),
      )}
      {!email && !push && !inbox && <p>Activez au moins un canal.</p>}
    </div>
  );
}
