'use client';

import { useState } from 'react';

export function RemoveKey({ pending, onRemove }: { pending: boolean; onRemove: () => void }) {
  const [asked, setAsked] = useState(false);
  if (!asked) {
    return (
      <button type="button" className="danger" onClick={() => setAsked(true)}>
        Retirer la clé
      </button>
    );
  }
  return (
    <div className="confirm">
      <p>Les push de cette app échoueront tout de suite.</p>
      <button type="button" className="danger" disabled={pending} onClick={onRemove}>
        Retirer la clé
      </button>
      <button type="button" className="secondary" onClick={() => setAsked(false)}>
        Annuler
      </button>
    </div>
  );
}
