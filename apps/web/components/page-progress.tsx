'use client';

import { useLinkStatus } from 'next/link';
import { createPortal, useFormStatus } from 'react-dom';

/**
 * Une barre en haut de l'écran quand la page demandée se fait attendre : le clic a été pris en
 * compte. À mettre dans le lien, ou dans le formulaire, qui mène à cette page.
 */
export function PageProgress() {
  const link = useLinkStatus();
  const form = useFormStatus();
  if (!link.pending && !form.pending) return null;
  return createPortal(<div className="page-progress" aria-hidden />, document.body);
}
