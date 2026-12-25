import { join } from 'node:path';
import type { NextConfig } from 'next';

// Sans elle, Next peut prendre un autre dossier parent pour la racine du dépôt
const root = join(__dirname, '../..');

const nextConfig: NextConfig = {
  output: 'standalone', // image Docker réduite au strict nécessaire
  outputFileTracingRoot: root,
  turbopack: { root },
  poweredByHeader: false,
  // Un fichier de messages à importer. L'API a la même limite.
  experimental: { serverActions: { bodySizeLimit: '5mb' } },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          // Ignoré en http, donc sans effet en local
          { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
        ],
      },
      {
        // Sinon Next la fait revérifier à chaque page, et les titres clignotent
        source: '/fonts/:file',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=604800' }],
      },
    ];
  },
};

export default nextConfig;
