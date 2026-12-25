import { Panel } from '@/components/page';
import { getRoles, getSession } from '@/lib/api';
import { InviteForm } from './invite-form';

export default async function InvitePage() {
  const [roles, { timezone, sso, passwords }] = await Promise.all([getRoles(), getSession()]);
  return (
    <Panel
      title="Inviter une personne"
      description={
        passwords
          ? 'Vous recevez un lien à lui transmettre. Elle choisit elle-même son mot de passe.'
          : `Elle entrera avec son compte ${sso}, à cette adresse email.`
      }
    >
      <InviteForm roles={roles} timezone={timezone} sso={sso} passwords={passwords} />
    </Panel>
  );
}
