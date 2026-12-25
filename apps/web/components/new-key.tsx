import { CopyBlock } from '@/components/copy-block';

/** La clé en clair, affichée une seule fois, prête à coller dans la config de l'app. */
export function NewKey({ value, notifyUrl }: { value: string; notifyUrl: string }) {
  return (
    <div className="notice" role="status">
      <p>
        <strong>Copiez cette clé maintenant, elle ne sera plus affichée.</strong> Elle se
        range dans les variables d&apos;environnement de l&apos;app, côté serveur
        uniquement.
      </p>
      <CopyBlock
        label="Variables à copier"
        text={`NOTIFY_URL=${notifyUrl}\nNOTIFY_API_KEY=${value}`}
      />
    </div>
  );
}
