import { useEffect, useState } from 'react';
import { previewMessage } from './message-actions';
import type { Preview, PreviewInput } from './types';

/** L'aperçu suit la saisie, avec un léger retard : c'est l'API qui le calcule. */
export function usePreview(app: string, message: PreviewInput) {
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState<string>();
  const key = JSON.stringify(message);
  useEffect(() => {
    let outdated = false;
    const timer = setTimeout(async () => {
      const result = await previewMessage(app, JSON.parse(key));
      if (outdated) return;
      if (result.ok) setPreview(result.data);
      setError(result.ok ? undefined : result.error);
    }, 200);
    return () => {
      outdated = true;
      clearTimeout(timer);
    };
  }, [app, key]);
  return { preview, error };
}
