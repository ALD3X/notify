export interface AccessKeyInfo {
  id: string;
  name: string;
  hint: string;
  created: string;
  lastUsed: string | null;
}

interface Props {
  row: AccessKeyInfo;
  canRevoke: boolean;
  /** On demande de confirmer. */
  confirming: boolean;
  revoking: boolean;
  onAsk: (id: string | null) => void;
  onRevoke: (id: string) => void;
}

export function AccessKey({ row, canRevoke, confirming, revoking, onAsk, onRevoke }: Props) {
  return (
    <li>
      <div>
        <strong>{row.name}</strong>
        {row.hint && <code>{row.hint}…</code>}
        <p>
          Créée le {row.created}.{' '}
          {row.lastUsed ? `Dernier appel le ${row.lastUsed}.` : 'Jamais utilisée.'}
        </p>
      </div>
      {confirming ? (
        <div className="confirm">
          <p>Les appels avec cette clé seront refusés tout de suite.</p>
          <button
            type="button"
            className="danger"
            disabled={revoking}
            onClick={() => onRevoke(row.id)}
          >
            Révoquer la clé
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => onAsk(null)}
          >
            Annuler
          </button>
        </div>
      ) : (
        canRevoke && (
          <button
            type="button"
            className="secondary"
            aria-label={`Révoquer la clé ${row.name}`}
            onClick={() => onAsk(row.id)}
          >
            Révoquer
          </button>
        )
      )}
    </li>
  );
}
