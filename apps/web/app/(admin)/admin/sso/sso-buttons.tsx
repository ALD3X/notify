import type { Sso } from '@/lib/types';
import type { StepId } from './progress';

interface Props {
  sso: Sso;
  onOpen: (step: StepId) => void;
}

/** Par où entrer dans l'assistant, selon ce qui est déjà réglé. */
export function SsoButtons({ sso: { live, draft }, onOpen }: Props) {
  const ready = live !== null && !draft;
  return (
    <div className="submit">
      {!ready && (
        <button type="button" onClick={() => onOpen(draft ? 'trial' : 'provider')}>
          {draft ? 'Terminer la configuration' : 'Configurer la connexion'}
        </button>
      )}
      {(draft ?? live) && (
        <button type="button" className={ready ? undefined : 'secondary'} onClick={() => onOpen('settings')}>
          Modifier
        </button>
      )}
      {ready && (
        <button type="button" className="secondary" onClick={() => onOpen('passwords')}>
          Régler les mots de passe
        </button>
      )}
    </div>
  );
}
