import type { MetadataRoute } from 'next';

/** Permet d'ajouter le dashboard à l'écran d'accueil : l'iPhone n'accepte les push qu'ainsi. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Notifications DVGroup',
    short_name: 'Notifications',
    lang: 'fr',
    start_url: '/',
    display: 'standalone',
    background_color: '#17223e',
    theme_color: '#17223e',
    icons: [192, 512].map((size) => ({
      src: `/icon-${size}.png`,
      sizes: `${size}x${size}`,
      type: 'image/png',
    })),
  };
}
