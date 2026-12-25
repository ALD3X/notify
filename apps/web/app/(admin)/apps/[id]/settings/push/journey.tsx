import { AppWindow, BellRing, Cloud, X, Check } from 'lucide-react';

export const STOPS = [
  { label: 'Inscription', icon: AppWindow, running: "Ce navigateur s'inscrit auprès de Google…" },
  { label: 'Envoi', icon: Cloud, running: 'Le push part vers Google…' },
  { label: 'Réception', icon: BellRing, running: 'Google a accepté le push. Il arrive…' },
];

interface Props {
  /** L'arrêt en cours, undefined avant l'essai. */
  stop: number | undefined;
  failed: boolean;
}

/** Le trajet du push d'essai, arrêt par arrêt. */
export function Journey({ stop, failed }: Props) {
  function stateOf(i: number) {
    if (stop === undefined || i > stop) return undefined;
    if (i < stop) return 'done';
    return failed ? 'failed' : 'running';
  }

  return (
    <ol className="journey">
      {STOPS.map(({ label, icon: Icon }, i) => {
        const state = stateOf(i);
        return (
          <li key={label} data-state={state}>
            <span className="stop">
              <Icon aria-hidden />
              {state === 'done' && <Check className="mark" aria-label="fait" />}
              {state === 'failed' && <X className="mark" aria-label="échec" />}
            </span>
            {label}
          </li>
        );
      })}
    </ol>
  );
}
