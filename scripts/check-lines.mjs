// Un fichier fait 100 lignes au plus : au-delà, il s'occupe de plusieurs sujets.
//   pnpm check-lines   échoue si un fichier dépasse (lancé par la CI)
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const MAX = 100;

/** Ceux qui ne peuvent pas être coupés, et pourquoi. */
const EXCEPTIONS = [
  /\.md$/, // de la documentation, pas du code
  /\.(svg|png|ico|woff2)$/,
  /^pnpm-lock\.yaml$/, // écrit par pnpm
  /^docs\/grafana\.json$/, // Grafana importe un seul fichier
  /^client\/notify\.ts$/, // se copie seul dans chaque app
  /^apps\/api\/migrations\/009_alerts\.sql$/, // déjà appliquée : elle ne change plus
];

const root = join(import.meta.dirname, '..');
const git = ['ls-files', '--cached', '--others', '--exclude-standard'];
const files = execFileSync('git', git, { cwd: root, encoding: 'utf8' }).trim().split('\n');

const long = files
  .filter((file) => !EXCEPTIONS.some((pattern) => pattern.test(file)) && existsSync(join(root, file)))
  .map((file) => [readFileSync(join(root, file), 'utf8').trimEnd().split('\n').length, file])
  .filter(([lines]) => lines > MAX)
  .sort(([a], [b]) => b - a);

if (long.length) {
  console.error(`Ces fichiers dépassent ${MAX} lignes. Sépare leurs sujets :`);
  for (const [lines, file] of long) console.error(`  ${lines}  ${file}`);
  process.exit(1);
}
console.log(`Aucun fichier au-dessus de ${MAX} lignes.`);
