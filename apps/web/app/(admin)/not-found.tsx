import { Link } from '@/components/link';
import { PageHeader, Panel } from '@/components/page';

export default function NotFound() {
  return (
    <>
      <PageHeader title="Page introuvable" />
      <Panel title="Rien à cette adresse">
        <p>
          Elle n&apos;existe pas, ou vos droits ne vous y donnent pas accès. Un administrateur
          peut les changer.
        </p>
        <p className="actions">
          <Link href="/" className="button">
            Voir vos apps
          </Link>
        </p>
      </Panel>
    </>
  );
}
