// .version (l'app) et .nvmrc (Node) font foi. Un package.json, un Dockerfile ou Chart.yaml ne
// peuvent pas les lire : ce script y recopie leur valeur.
//   pnpm sync-versions           après avoir changé .version ou .nvmrc
//   pnpm sync-versions --check   ne modifie rien, échoue si une copie diffère (lancé par la CI)
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { check } = parseArgs({ options: { check: { type: 'boolean' } } }).values;

const root = join(import.meta.dirname, '..');
const read = (file) => readFileSync(join(root, file), 'utf8');
const find = (pattern) =>
  globSync(pattern, { cwd: root }).map((file) => file.replaceAll('\\', '/'));

function fail(message) {
  console.error(message);
  process.exit(1);
}

function source(file, format, example) {
  const [, version] = read(file).trim().match(format) ?? [];
  return version ?? fail(`${file} doit contenir un numéro comme ${example}.`);
}

const app = source('.version', /^(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/, '1.0.0');
const node = source('.nvmrc', /^v?(\d+(?:\.\d+){0,2})$/, '24 ou 24.21.0');
const major = node.split('.')[0];

const packages = ['package.json', ...find('{apps/*,client,e2e}/package.json')];
const typed = packages.filter((file) => read(file).includes('"@types/node"'));
const images = [...find('apps/*/Dockerfile'), 'docker-compose.yml'];

// Chaque motif désigne la version seule, pour ne rien changer autour
const copies = [
  [packages, /(?<=^  "version": ")[^"]+/gm, app],
  [['helm/notify/Chart.yaml'], /(?<=^(?:version|appVersion): ).+/gm, app],
  [['package.json'], /(?<="node": ")[^"]+/g, `${major}.x`],
  [typed, /(?<="@types\/node": ")[^"]+/g, `^${major}`],
  [images, /(?<=(?:FROM|image:) node:)[\d.]+/g, node],
  [['docs/stack.md'], /(?<=^\| Node\.js \| )[\d.]+/gm, node],
];

const contents = new Map();
const changes = [];
for (const [files, pattern, version] of copies) {
  for (const file of files) {
    const text = contents.get(file) ?? read(file);
    // Sans cette erreur, une copie écrite autrement échapperait au contrôle
    if (text.search(pattern) < 0) {
      fail(`${file} : version introuvable. Corrige ce fichier, ou scripts/sync-versions.mjs.`);
    }
    const updated = text.replace(pattern, (current) => {
      if (current !== version) changes.push({ file, current, version });
      return version;
    });
    contents.set(file, updated);
  }
}

if (changes.length === 0) {
  console.log(`Versions à jour : app ${app}, Node ${node}.`);
} else if (check) {
  for (const { file, current, version } of changes) {
    console.error(`${file} : ${current} au lieu de ${version}`);
  }
  fail('Lance « pnpm sync-versions » pour corriger.');
} else {
  for (const file of new Set(changes.map((change) => change.file))) {
    writeFileSync(join(root, file), contents.get(file));
  }
  for (const { file, current, version } of changes) {
    console.log(`${file} : ${current} → ${version}`);
  }
  if (changes.some(({ version }) => version === `^${major}`)) {
    console.log('Lance « pnpm install » pour mettre à jour pnpm-lock.yaml.');
  }
}
