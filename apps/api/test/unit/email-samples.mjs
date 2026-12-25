import { toHtml } from '../../dist/markup.js';

export const style = {
  name: 'Ma Boutique',
  color: '#3ea2f7',
  footer: '',
  siteUrl: 'https://boutique.fr',
  logo: null,
};
export const email = { title: 'Bonjour', body: '', format: 'text', button: null, link: null };
export const same = (href) => href;
/** Sans les styles, pour lire la structure. */
export const bare = (source) => toHtml(source, same).replace(/ style="[^"]*"/g, '').replace(/\n/g, '');
