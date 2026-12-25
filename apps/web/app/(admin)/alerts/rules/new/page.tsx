import { Panel } from '@/components/page';
import { getAlerting, getApps, getRoles, getUsers } from '@/lib/api';
import { RuleForm } from '@/app/(admin)/alerts/rules/rule-form';

export default async function NewRulePage() {
  const [apps, roles, users, { channels }] = await Promise.all([
    getApps(),
    getRoles(),
    getUsers(),
    getAlerting(),
  ]);
  return (
    <Panel title="Nouvelle règle">
      <RuleForm
        apps={apps.map((app) => app.id)}
        roles={roles}
        users={users.map((user) => user.email)}
        channels={channels}
      />
    </Panel>
  );
}
