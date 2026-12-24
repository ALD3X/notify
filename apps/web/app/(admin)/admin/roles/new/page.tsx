import { Panel } from '@/components/page';
import { getApps } from '@/lib/api';
import { RoleForm } from '../role-form';

export default async function NewRolePage() {
  const apps = await getApps();
  return (
    <Panel title="Nouveau rôle">
      <RoleForm apps={apps.map((app) => app.id)} />
    </Panel>
  );
}
