import { Building2 } from 'lucide-react';

/** name : celui du compte d'entreprise. Pas un <Link> : la réponse mène hors du dashboard. */
export function SsoLink({ name, secondary }: { name: string; secondary?: boolean }) {
  return (
    <a href="/login/sso" className={secondary ? 'button secondary sso' : 'button sso'}>
      <Building2 aria-hidden />
      Se connecter avec {name}
    </a>
  );
}
