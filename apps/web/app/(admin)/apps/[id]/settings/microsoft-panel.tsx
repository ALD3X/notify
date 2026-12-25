import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import type { AppDetails } from '@/lib/types';
import { SendersForm } from './senders-form';

interface Props {
  app: AppDetails;
  /** Seul un administrateur ouvre des adresses. */
  admin: boolean;
}

export function MicrosoftPanel({ app, admin }: Props) {
  if (!app.microsoft && !app.senders.length && !admin) return null;
  return (
    <Panel
      id="microsoft"
      title="Adresses Microsoft 365"
      description="Les boîtes depuis lesquelles cette app peut écrire : une adresse partagée, ou celle de la personne qui envoie l'email. Toute autre adresse est refusée."
    >
      {!app.microsoft ? (
        <p>
          Le service n&apos;est pas encore relié à Microsoft 365.{' '}
          {admin && <Link href="/admin/microsoft">Le relier</Link>}
        </p>
      ) : admin ? (
        <SendersForm app={app.id} senders={app.senders} />
      ) : (
        <>
          <p>{app.senders.join(', ') || 'Aucune adresse pour le moment.'}</p>
          <p className="hint">Seul un administrateur peut changer cette liste.</p>
        </>
      )}
    </Panel>
  );
}
