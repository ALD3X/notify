import { Panel } from '@/components/page';
import { getRoles, getSession } from '@/lib/api';
import { InviteForm } from './invite-form';

export default async function InvitePage() {
  const [roles, { timezone }] = await Promise.all([getRoles(), getSession()]);
  return (
    <Panel
      title="Inviter une personne"
      description="Vous recevez un lien à lui transmettre. Elle choisit elle-même son mot de passe."
    >
      <InviteForm roles={roles} timezone={timezone} />
    </Panel>
  );
}
