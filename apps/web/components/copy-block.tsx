'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

/** Du texte à copier : une clé, ou le code à coller dans une app. */
export function CopyBlock({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2_000);
  }

  return (
    <div className="copy-block">
      <pre tabIndex={0} aria-label={label}>
        {text}
      </pre>
      {/* Le navigateur ne donne accès au presse-papiers qu'en HTTPS ou en local. */}
      <button type="button" className="secondary" onClick={copy}>
        {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
        <span aria-live="polite">{copied ? 'Copié' : 'Copier'}</span>
      </button>
    </div>
  );
}
