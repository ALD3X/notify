'use client';

import { Pause, Play } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

interface Props {
  seconds: number;
  /** Moment où les chiffres affichés ont été lus. Il change à chaque mise à jour. */
  readAt: string;
  /** Le même, prêt à afficher. */
  clock: string;
}

/** Met la page à jour toute seule, tant que l'onglet est visible. */
export function AutoRefresh({ seconds, readAt, clock }: Props) {
  const router = useRouter();
  const [paused, setPaused] = useState(false);

  // L'attente repart à chaque nouvelle lecture : deux mises à jour ne se chevauchent pas.
  useEffect(() => {
    if (paused) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') router.refresh();
    };
    const timer = setTimeout(refresh, seconds * 1_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [router, seconds, paused, readAt]);

  return (
    <p className="refresh" data-paused={paused || undefined}>
      <span>
        {paused ? 'En pause depuis' : 'À jour à'} <time dateTime={readAt}>{clock}</time>
      </span>
      <button type="button" className="quiet" onClick={() => setPaused(!paused)}>
        {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
        {paused ? 'Reprendre' : 'Pause'}
      </button>
    </p>
  );
}
