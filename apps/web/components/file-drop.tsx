import { LoaderCircle, Upload } from 'lucide-react';
import { useState } from 'react';

interface Props {
  accept: string;
  label: string;
  /** Ce qui se passe pendant que le fichier est traité. */
  pending?: string | false;
  onFile: (file: File) => void;
}

/** Une zone où choisir ou déposer un fichier. */
export function FileDrop({ accept, label, pending, onFile }: Props) {
  const [over, setOver] = useState(false);

  function read(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (file) onFile(file);
    input.value = ''; // le même fichier peut être déposé une seconde fois
  }

  return (
    // Le champ couvre toute la zone : le navigateur gère le clic et le dépôt.
    <label className="drop" data-over={over}>
      <input
        type="file"
        accept={accept}
        disabled={Boolean(pending)}
        onChange={(e) => read(e.currentTarget)}
        onDragEnter={() => setOver(true)}
        onDragLeave={() => setOver(false)}
        onDrop={() => setOver(false)}
      />
      {pending ? <LoaderCircle className="spin" aria-hidden /> : <Upload aria-hidden />}
      <strong role="status">{pending || label}</strong>
      <span>{pending ? 'Quelques secondes' : 'ou glissez-le ici'}</span>
    </label>
  );
}
