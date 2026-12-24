'use client';

import { useEffect } from 'react';

export default function ErrorPage() {
  // Un dashboard laissé ouvert revient tout seul quand le service redémarre.
  useEffect(() => {
    const timer = setTimeout(() => location.reload(), 15_000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <main className="message">
      <h1>Cette page ne peut pas s&apos;afficher.</h1>
      <p>
        Le service de notifications ne répond pas. Les messages déjà acceptés partiront à
        son retour, et cette page se recharge toute seule.
      </p>
      <button type="button" onClick={() => location.reload()}>
        Recharger la page
      </button>
    </main>
  );
}
