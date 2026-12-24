'use client';

import { AppWindow, BellRing, Check, Cloud, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { FormError } from '@/components/form';
import { onPushReceived, registerBrowser } from '@/lib/browser-push';
import { sendTestPush } from '@/lib/push-actions';

const STOPS = [
  { label: 'Inscription', icon: AppWindow, running: "Ce navigateur s'inscrit auprès de Google…" },
  { label: 'Envoi', icon: Cloud, running: 'Le push part vers Google…' },
  { label: 'Réception', icon: BellRing, running: 'Google a accepté le push. Il arrive…' },
];
const RECEIVED = STOPS.length;
const LATE = 15_000;

interface Props {
  app: string;
  /** Les réglages du SDK Firebase. */
  config: Record<string, string>;
  vapidKey: string;
}

/** Un push de bout en bout, dont on suit le trajet jusqu'à ce navigateur. */
export function PushTest({ app, config, vapidKey }: Props) {
  const [stop, setStop] = useState<number>(); // l'arrêt en cours, undefined avant l'essai
  const [error, setError] = useState<string>();
  const [late, setLate] = useState(false);
  const running = stop !== undefined && stop < 2 && !error;

  useEffect(() => onPushReceived(() => setStop(RECEIVED)), []);
  useEffect(() => {
    if (stop !== 2) return;
    const timer = setTimeout(() => setLate(true), LATE);
    return () => clearTimeout(timer);
  }, [stop]);

  async function run() {
    setStop(0);
    setError(undefined);
    setLate(false);
    try {
      const fid = await registerBrowser(config, vapidKey);
      setStop(1);
      const sent = await sendTestPush(app, fid);
      if (!sent.ok) throw new Error(sent.error);
      // Le push arrive parfois avant la réponse du serveur.
      setStop((now) => (now === RECEIVED ? now : 2));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function stateOf(i: number) {
    if (stop === undefined || i > stop) return undefined;
    if (i < stop) return 'done';
    return error ? 'failed' : 'running';
  }

  return (
    <div className="test" data-received={stop === RECEIVED || undefined}>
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
      <div className="outcome">
        <p role="status">
          {stop === RECEIVED
            ? 'Le push est arrivé, tout fonctionne.'
            : stop !== undefined && !error && !late && STOPS[stop].running}
        </p>
        <FormError>{error}</FormError>
        {stop === RECEIVED && (
          <p>
            Rien ne s&apos;est affiché&nbsp;? L&apos;ordinateur masque la notification : vérifiez ses
            réglages et le mode Ne pas déranger.
          </p>
        )}
        {late && stop === 2 && (
          <p>
            Google a accepté le push, mais il n&apos;arrive pas. Un pare-feu ou une extension
            bloque peut-être les notifications de ce navigateur.
          </p>
        )}
      </div>
      <button
        type="button"
        className={stop === undefined ? undefined : 'secondary'}
        disabled={running}
        onClick={run}
      >
        {stop === undefined ? "M'envoyer un push" : 'Recommencer'}
      </button>
    </div>
  );
}
