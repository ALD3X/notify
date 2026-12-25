import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import { Table } from '@/components/table';
import { getApp } from '@/lib/api';

export default async function MessagesPage({ params }: PageProps<'/apps/[id]/messages'>) {
  const { id, messages, hours, rights } = await getApp((await params).id);

  return (
    <Panel
      title="Messages"
      description="Un message par événement. L'app envoie le nom de l'événement, le service choisit le texte et les canaux."
      aside={
        <div className="actions-row">
          <Link href={`/apps/${id}/copy-messages`} className="button secondary">
            {rights.write ? 'Exporter ou importer' : 'Exporter'}
          </Link>
          {rights.write && (
            <Link href={`/apps/${id}/new-message`} className="button">
              Ajouter un message
            </Link>
          )}
        </div>
      }
    >
      {messages.length === 0 ? (
        <p>Aucun message. Tant qu&apos;il n&apos;y en a pas, l&apos;app ne peut rien envoyer.</p>
      ) : (
        <Table label="Messages">
          <thead>
            <tr>
              <th>Événement</th>
              <th>Email</th>
              <th>Push</th>
              <th>Cloche</th>
            </tr>
          </thead>
          <tbody>
            {messages.map(({ event, anytime, label, email, push, inbox }) => (
              <tr key={event}>
                <td>
                  <Link href={`/apps/${id}/messages/${encodeURIComponent(event)}`}>
                    {event}
                  </Link>
                  {hours && anytime && <span className="badge">À toute heure</span>}
                  {label && <span className="badge">Peut être refusé</span>}
                </td>
                <td>{email?.title ?? 'Non envoyé'}</td>
                <td>{push?.title ?? 'Non envoyé'}</td>
                <td>{inbox?.title ?? 'Non affiché'}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Panel>
  );
}
