import { notFound } from 'next/navigation';
import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import { getRoles, getSession, getUsers } from '@/lib/api';
import type { Session, User } from '@/lib/types';
import { RemoveUser } from './remove-user';
import { ResetPassword } from './reset-password';
import { RolesForm } from './roles-form';

/** Ce que réinitialiser l'accès veut dire, selon la façon dont la personne se connecte. */
function resetPanel(user: User, { sso, passwords }: Session) {
  if (!passwords) {
    return user.sso
      ? {
          title: 'Adresse passée à une autre personne',
          description: `Réinitialiser ferme ses sessions et oublie le compte ${sso} relié. Le prochain à se connecter avec cette adresse aura cet accès.`,
        }
      : {
          title: 'Pas encore venue',
          description: `Cette personne entrera avec son compte ${sso}, à cette adresse email.`,
        };
  }
  if (!user.active) {
    return {
      title: 'Lien perdu ou expiré',
      description: "Un nouveau lien remplace le précédent. Cette personne n'est pas encore venue.",
    };
  }
  return {
    title: 'Mot de passe oublié',
    description: `Un nouveau lien coupe tout de suite son mot de passe actuel et ferme ses sessions.${user.sso ? ` Son compte ${sso} se reliera de nouveau à sa prochaine connexion.` : ''}`,
  };
}

export default async function UserPage({ params }: PageProps<'/admin/users/[email]'>) {
  const email = decodeURIComponent((await params).email);
  const [users, roles, session] = await Promise.all([getUsers(), getRoles(), getSession()]);
  const user = users.find((u) => u.email === email);
  if (!user) notFound();
  const self = email === session.email;

  return (
    <>
      <Panel title={email} description={self ? 'Votre propre accès.' : undefined}>
        <RolesForm email={email} roles={roles} current={user.roles} byGroup={user.groupRoles} />
      </Panel>
      {self ? (
        <Panel title="Connexion">
          <p>
            Votre connexion se règle dans <Link href="/account">votre compte</Link>. Pour retirer
            votre accès, demandez à un autre administrateur.
          </p>
        </Panel>
      ) : (
        <>
          <Panel {...resetPanel(user, session)}>
            <ResetPassword
              user={user}
              timezone={session.timezone}
              sso={session.sso}
              passwords={session.passwords}
            />
          </Panel>
          <Panel
            title="Retirer l'accès"
            description="Cette personne est déconnectée tout de suite. Ce qu'elle a fait reste dans l'historique."
          >
            <RemoveUser email={email} />
          </Panel>
        </>
      )}
    </>
  );
}
