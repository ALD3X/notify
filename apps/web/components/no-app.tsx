import { Link } from '@/components/link';
import { Panel } from '@/components/page';

export function NoApp({ canCreate }: { canCreate: boolean }) {
  if (!canCreate) {
    return (
      <Panel title="Vous n'avez accès à aucune app">
        <p>Vos rôles ne montrent rien pour l&apos;instant. Demandez à un administrateur.</p>
      </Panel>
    );
  }
  return (
    <Panel title="Aucune app pour l'instant">
      <p>
        Chaque app a sa clé d&apos;accès et ses messages. Commencez par en ajouter une.
      </p>
      <p className="actions">
        <Link href="/new-app" className="button">
          Ajouter une app
        </Link>
      </p>
    </Panel>
  );
}
