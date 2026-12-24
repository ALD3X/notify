/** Fuseau dans lequel le dashboard découpe les jours et affiche les heures. */
export const timezone = () => process.env.TIMEZONE ?? 'Europe/Paris';

/** Adresse des pages ouvertes aux personnes qui reçoivent les emails. null si elle manque. */
export const publicUrl = () => process.env.PUBLIC_URL?.replace(/\/+$/, '') || null;
