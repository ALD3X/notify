import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import { Table } from '@/components/table';
import { getRoles, getSession, getUsers } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import type { User } from '@/lib/types';

interface LastSeenProps {
  user: User;
  timezone: string;
  /** Sinon, personne n'a de lien à utiliser. */
  passwords: boolean;
}

/** Où en est l'accès : la dernière connexion, ou l'invitation en attente. */
function LastSeen({ user, timezone, passwords }: LastSeenProps) {
  if (user.active || !passwords) {
    return user.lastLoginAt ? formatDateTime(user.lastLoginAt, timezone) : 'Jamais';
  }
  const valid = user.invitedUntil && new Date(user.invitedUntil) > new Date();
  return valid ? (
    <span className="badge info">
      Invitation valable jusqu&apos;au {formatDateTime(user.invitedUntil!, timezone)}
    </span>
  ) : (
    <span className="badge warning">Invitation expirée</span>
  );
}

export default async function UsersPage() {
  const [users, roles, { email, timezone, passwords }] = await Promise.all([
    getUsers(),
    getRoles(),
    getSession(),
  ]);

  return (
    <Panel
      title="Personnes"
      description="Chacune voit et modifie ce que ses rôles permettent, et rien d'autre."
      aside={
        <Link href="/admin/users/new" className="button">
          Inviter une personne
        </Link>
      }
    >
      <Table label="Personnes" className="rows">
        <thead>
          <tr>
            <th>Email</th>
            <th>Rôles</th>
            <th>Dernière connexion</th>
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.email}>
              <td data-main>
                <Link href={`/admin/users/${encodeURIComponent(user.email)}`}>{user.email}</Link>
                {user.email === email && <small>Vous</small>}
                {user.twoFactor && <small>Double authentification active</small>}
              </td>
              <td>
                {roles
                  .filter((role) => user.roles.includes(role.id))
                  .map((role) => role.name)
                  .join(', ') || <span className="badge warning">Aucun rôle, aucun accès</span>}
              </td>
              <td>
                <LastSeen user={user} timezone={timezone} passwords={passwords} />
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Panel>
  );
}
