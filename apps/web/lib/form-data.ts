/** Un champ de formulaire, sans les espaces autour. */
export const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
