import { notFound } from 'next/navigation';
import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import { getRoles, getSession, getUsers } from '@/lib/api';
import { RemoveUser } from './remove-user';
import { ResetPassword } from './reset-password';
import { RolesForm } from './roles-form';

export default async function UserPage({ params }: PageProps<'/admin/users/[email]'>) {
  const email = decodeURIComponent((await params).email);
  const [users, roles, session] = await Promise.all([getUsers(), getRoles(), getSession()]);
  const user = users.find((u) => u.email === email);
  if (!user) notFound();
  const self = email === session.email;

  return (
    <>
      <Panel title={email} description={self ? 'Votre propre accès.' : undefined}>
        <RolesForm email={email} roles={roles} current={user.roles} />
      </Panel>
      {self ? (
        <Panel title="Mot de passe">
          <p>
            Le vôtre se change dans <Link href="/account">votre compte</Link>. Pour retirer votre
            accès, demandez à un autre administrateur.
          </p>
        </Panel>
      ) : (
        <>
          <Panel
            title={user.active ? 'Mot de passe oublié' : 'Lien perdu ou expiré'}
            description={
              user.active
                ? 'Un nouveau lien coupe tout de suite son mot de passe actuel et ferme ses sessions.'
                : "Un nouveau lien remplace le précédent. Cette personne n'a pas encore choisi son mot de passe."
            }
          >
            <ResetPassword email={email} active={user.active} timezone={session.timezone} />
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
