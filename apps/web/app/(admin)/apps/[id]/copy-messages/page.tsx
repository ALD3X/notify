import { Download } from 'lucide-react';
import { Panel } from '@/components/page';
import { getApp } from '@/lib/api';
import { ImportMessages } from './import-messages';

export default async function CopyMessagesPage({ params }: PageProps<'/apps/[id]/copy-messages'>) {
  const { id, rights } = await getApp((await params).id);
  return (
    <>
      <Panel
        title="Exporter les messages d'ici"
        description="Un fichier avec tous les messages de l'app, son logo, sa couleur et son pied de page. Ouvrez ensuite cette même page dans l'autre environnement pour l'importer."
      >
        <a href={`/apps/${id}/copy-messages/file`} download className="button secondary">
          <Download aria-hidden />
          Télécharger le fichier
        </a>
      </Panel>
      {rights.write && (
        <Panel
          title="Importer des messages"
          description="Rien ne change avant votre accord : vous voyez d'abord les différences, et vous choisissez."
        >
          <ImportMessages app={id} />
        </Panel>
      )}
    </>
  );
}
