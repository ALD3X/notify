import { notFound } from 'next/navigation';
import { Panel } from '@/components/page';
import { getAlerting, getApps, getRoles, getUsers } from '@/lib/api';
import { RuleForm } from '@/app/(admin)/alerts/rules/rule-form';
import { DeleteRule } from './delete-rule';

export default async function RulePage({ params }: PageProps<'/alerts/rules/[id]'>) {
  const { id } = await params;
  const [apps, roles, users, { rules, channels }] = await Promise.all([
    getApps(),
    getRoles(),
    getUsers(),
    getAlerting(),
  ]);
  const rule = rules.find((r) => r.id === id);
  if (!rule) notFound();
  return (
    <Panel title={rule.name} aside={<DeleteRule id={rule.id} name={rule.name} />}>
      <RuleForm
        apps={apps.map((app) => app.id)}
        roles={roles}
        users={users.map((user) => user.email)}
        channels={channels}
        rule={rule}
      />
    </Panel>
  );
}
