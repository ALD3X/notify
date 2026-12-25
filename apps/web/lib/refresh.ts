import { revalidatePath } from 'next/cache';

/** Les droits et le nombre d'alertes changent toutes les pages, navigation comprise. */
export const refresh = () => revalidatePath('/', 'layout');
