import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    tsconfigPaths: true, // le raccourci @/ de tsconfig.json
    // Next remplace lui-même ce module, qui interdit l'import côté navigateur
    alias: { 'server-only': 'next/dist/compiled/server-only/empty.js' },
  },
  test: {
    restoreMocks: true,
    unstubGlobals: true,
    projects: [
      { extends: true, test: { name: 'logique', include: ['test/**/*.test.ts'] } },
      {
        // Le navigateur simulé est lent à charger : réservé aux composants
        extends: true,
        test: {
          name: 'composants',
          include: ['test/**/*.test.tsx'],
          environment: 'jsdom',
          setupFiles: 'test/setup.ts',
        },
      },
    ],
  },
});
