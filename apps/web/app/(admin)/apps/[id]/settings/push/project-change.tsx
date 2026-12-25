interface Props {
  /** Ce que l'API demande de confirmer. */
  question: string;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ProjectChange({ question, pending, onConfirm, onCancel }: Props) {
  return (
    <div className="notice" role="alert">
      <p>{question}</p>
      <div className="confirm">
        <button
          type="button"
          className="danger"
          disabled={pending}
          onClick={onConfirm}
        >
          Changer de projet
        </button>
        <button type="button" className="secondary" onClick={onCancel}>
          Annuler
        </button>
      </div>
    </div>
  );
}
