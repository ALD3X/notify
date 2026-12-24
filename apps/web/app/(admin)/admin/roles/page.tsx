import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import { Table } from '@/components/table';
import { getRoles } from '@/lib/api';
import { formatCount } from '@/lib/format';
import { describeRole } from '@/lib/rights';

export default async function RolesPage() {
  const roles = await getRoles();
  return (
    <Panel
      title="Rôles"
      description="Un rôle réunit des droits sur une ou plusieurs apps. Une personne peut en avoir plusieurs : ses droits s'additionnent."
      aside={
        <Link href="/admin/roles/new" className="button">
          Créer un rôle
        </Link>
      }
    >
      <Table label="Rôles" className="rows">
        <thead>
          <tr>
            <th>Rôle</th>
            <th>Droits</th>
            <th className="num">Personnes</th>
          </tr>
        </thead>
        <tbody>
          {roles.map((role) => (
            <tr key={role.id}>
              <td data-main>
                <Link href={`/admin/roles/${role.id}`}>{role.name}</Link>
              </td>
              <td>{describeRole(role)}</td>
              <td className="num">
                {formatCount(role.users.length)}
                <span className="unit"> {role.users.length < 2 ? 'personne' : 'personnes'}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Panel>
  );
}
