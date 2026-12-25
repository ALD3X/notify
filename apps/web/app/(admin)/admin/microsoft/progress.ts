import { plural } from '@/lib/format';
import { formatDay } from '@/lib/microsoft';
import type { Microsoft } from '@/lib/types';

export type StepId = 'registration' | 'mailboxes' | 'test' | 'apps';

/** Où en est la configuration. L'API fait foi : rien n'est retenu ici. */
export function progress({ link, apps }: Microsoft) {
  // Rien ne dit quelles boîtes sont ouvertes dans Exchange, sinon un email qui part.
  const tested = Boolean(link?.testedAt);
  const ready = apps.filter(({ senders }) => senders.length > 0).length;
  return [
    {
      id: 'registration',
      label: 'Inscription',
      done: link !== null,
      detail: link ? `Jusqu'au ${formatDay(link.expiresOn)}` : undefined,
    },
    {
      id: 'mailboxes',
      label: 'Boîtes ouvertes',
      done: tested,
      detail: link?.everywhere ? 'Toutes' : tested ? 'Certaines' : undefined,
    },
    { id: 'test', label: 'Essai', done: tested, detail: undefined },
    {
      id: 'apps',
      label: 'Vos apps',
      done: ready > 0,
      detail: ready ? plural(ready, 'app prête', 'apps prêtes') : undefined,
    },
  ] as const;
}
