import { Link } from '@/components/link';
import { Panel } from '@/components/page';
import { Table } from '@/components/table';
import { describeRule } from '@/lib/alert-rules';
import { levelOf } from '@/lib/alerts';
import { getAlerting, getRoles } from '@/lib/api';

export default async function RulesPage() {
  const [{ rules, channels }, roles] = await Promise.all([getAlerting(), getRoles()]);
  return (
    <Panel
      title="Qui prévenir"
      description="Une alerte est comparée à chaque règle. Une personne visée par plusieurs règles n'est prévenue qu'une fois, et seulement pour les apps qu'elle peut lire."
      aside={
        <Link href="/alerts/rules/new" className="button">
          Créer une règle
        </Link>
      }
    >
      {rules.length ? (
        <Table label="Règles d'alerte" className="rows">
          <thead>
            <tr>
              <th>Règle</th>
              <th>À partir de</th>
              <th>Sur</th>
              <th>Qui</th>
              <th>Quand</th>
            </tr>
          </thead>
          <tbody>
            {rules.map((rule) => {
              const { scope, who, when } = describeRule(rule, roles, channels);
              const level = levelOf(rule.level);
              return (
                <tr key={rule.id}>
                  <td data-main>
                    <Link href={`/alerts/rules/${rule.id}`}>{rule.name}</Link>
                    {!rule.active && <small>En pause</small>}
                  </td>
                  <td>
                    <span className={level.badge}>{level.name}</span>
                  </td>
                  <td>{scope}</td>
                  <td>{who}</td>
                  <td>{when}</td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      ) : (
        <p>Aucune règle : les alertes s&apos;affichent ici, mais personne n&apos;est prévenu.</p>
      )}
    </Panel>
  );
}
