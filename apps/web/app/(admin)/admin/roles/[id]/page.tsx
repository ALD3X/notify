import { notFound } from 'next/navigation';
import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import { getApps, getRoles } from '@/lib/api';
import { plural } from '@/lib/format';
import { RoleForm } from '../role-form';
import { DeleteRole } from './delete-role';

export default async function RolePage({ params }: PageProps<'/admin/roles/[id]'>) {
  const { id } = await params;
  const [apps, roles] = await Promise.all([getApps(), getRoles()]);
  const role = roles.find((r) => r.id === id);
  if (!role) notFound();

  return (
    <>
      <Panel title={role.name}>
        <RoleForm apps={apps.map((app) => app.id)} role={role} />
      </Panel>
      <Panel title={plural(role.users.length, 'personne a ce rôle', 'personnes ont ce rôle')}>
        {role.users.length ? (
          <ul className="people">
            {role.users.map((email) => (
              <li key={email}>
                <Link href={`/admin/users/${encodeURIComponent(email)}`}>{email}</Link>
              </li>
            ))}
          </ul>
        ) : (
          <p>
            Il se donne depuis la page d&apos;une <Link href="/admin/users">personne</Link>.
          </p>
        )}
      </Panel>
      <Panel
        title="Supprimer ce rôle"
        description="Les personnes qui l'ont perdent aussitôt les droits qu'il donne, sauf si un autre rôle les donne aussi."
      >
        <DeleteRole id={role.id} name={role.name} />
      </Panel>
    </>
  );
}
