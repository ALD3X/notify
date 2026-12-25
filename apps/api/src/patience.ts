import type { Mail } from './mail.js';

/** Le temps laissé à un envoi : un gros fichier met plus longtemps à partir. */
export const patience = (mail: Mail) => (mail.files?.length ? 60_000 : 15_000);
