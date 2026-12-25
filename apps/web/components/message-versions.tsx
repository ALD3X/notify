'use client';

import { useState, useTransition } from 'react';
import { FormError } from '@/components/form';
import { readVersion } from '@/lib/message-actions';
import type { MessageInput } from '@/lib/types';

export interface PastVersion {
  id: string;
  when: string;
  /** null : l'état d'avant la première version gardée. */
  by: string | null;
  changes: string[];
}

interface Props {
  app: string;
  event: string;
  /** De la plus récente, celle en service, à la plus ancienne. */
  versions: PastVersion[];
  onLoad: (message: MessageInput) => void;
}

const SHOWN = 5;

export function MessageVersions({ app, event, versions, onLoad }: Props) {
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function load(id: string) {
    startTransition(async () => {
      const result = await readVersion(app, event, id);
      setError(result.ok ? undefined : result.error);
      if (!result.ok) return;
      onLoad(result.data);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  const name = ({ when, by }: PastVersion) => (by ? when : `Avant le ${when}`);

  const row = (version: PastVersion) => (
    <li key={version.id}>
      <div>
        <strong>{name(version)}</strong>
        <p>
          {version.by ?? "État d'origine"}
          {version.changes.length > 0 && `. Changé : ${version.changes.join(', ')}.`}
        </p>
      </div>
      {version === versions[0] ? (
        <span className="badge success">En service</span>
      ) : (
        <button
          type="button"
          className="secondary"
          disabled={pending}
          aria-label={`Reprendre la version : ${name(version)}`}
          onClick={() => load(version.id)}
        >
          Reprendre
        </button>
      )}
    </li>
  );

  return (
    <>
      <ul className="keys">{versions.slice(0, SHOWN).map(row)}</ul>
      {versions.length > SHOWN && (
        <details>
          <summary>Versions plus anciennes</summary>
          <ul className="keys">{versions.slice(SHOWN).map(row)}</ul>
        </details>
      )}
      <FormError>{error}</FormError>
    </>
  );
}
