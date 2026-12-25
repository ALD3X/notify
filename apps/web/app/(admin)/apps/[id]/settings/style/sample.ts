import type { PreviewInput } from '@/lib/types';

/** Le message que montre l'aperçu. */
export const SAMPLE: Omit<PreviewInput, 'style'> = {
  email: {
    title: 'Un exemple de message',
    body: 'Bonjour {{prenom}},\n\nVoici à quoi ressemblent les emails de cette app, écrits en **texte simple**.\n\n- Le logo est en haut\n- Le pied de page est en bas',
    format: 'text',
    button: 'Un bouton',
  },
  push: null,
  inbox: null,
  link: 'https://exemple.fr',
  label: null,
  data: { prenom: 'Camille' },
};

/** Le fichier en base64, sans le préfixe data:. */
export const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
