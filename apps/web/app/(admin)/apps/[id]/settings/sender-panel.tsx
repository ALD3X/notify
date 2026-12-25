import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import type { AppDetails } from '@/lib/types';
import { SenderForm } from './sender-form';

export function SenderPanel({ app }: { app: AppDetails }) {
  const { rights } = app;
  return (
    <Panel
      title="Expéditeur des emails"
      aside={
        rights.write && (
          <Link href={`/apps/${app.id}/settings/style`} className="button secondary">
            Logo, couleur et pied de page
          </Link>
        )
      }
    >
      {rights.write ? (
        <SenderForm
          id={app.id}
          senderName={app.senderName}
          senderEmail={app.senderEmail}
          provider={app.provider}
          microsoft={app.microsoft}
        />
      ) : (
        <p>
          {app.senderName} <code>{app.senderEmail}</code>
          {app.provider === 'microsoft' && ', par Microsoft 365'}
        </p>
      )}
    </Panel>
  );
}
