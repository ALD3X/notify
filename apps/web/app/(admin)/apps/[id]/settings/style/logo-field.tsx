import { FileDrop } from '@/components/file-drop';

interface Props {
  /** Un logo est en place, ou vient d'être choisi. */
  shown: boolean;
  onFile: (file: File) => void;
  onRemove: () => void;
}

export function LogoField({ shown, onFile, onRemove }: Props) {
  return (
    <>
      <div className="field">
        <span className="label">Logo</span>
        <FileDrop
          accept="image/png,image/jpeg"
          label={shown ? 'Remplacer le logo' : 'Choisissez un logo'}
          onFile={onFile}
        />
        <p>PNG ou JPEG, 100 Ko au plus. Il s&apos;affiche sur 200 pixels de large au plus.</p>
      </div>
      {shown && (
        <button type="button" className="secondary" onClick={onRemove}>
          Retirer le logo
        </button>
      )}
    </>
  );
}
