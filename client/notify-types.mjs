// Écrit les types des messages de ton app, d'après ceux du dashboard. À lancer dans ton app
// après y avoir ajouté ou changé un message :
//   node --env-file=.env notify-types.mjs src/notify-events.d.ts
// TypeScript refuse alors un événement inconnu, et une variable oubliée. Avec --check, rien
// n'est écrit : la commande échoue si le fichier n'est plus à jour, ce qui sert dans une CI.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { check: { type: 'boolean' } },
});
const file = positionals[0] ?? 'notify-events.d.ts';

function fail(message) {
  console.error(message);
  process.exit(1);
}

const { NOTIFY_URL, NOTIFY_API_KEY } = process.env;
if (!NOTIFY_URL || !NOTIFY_API_KEY) fail('NOTIFY_URL et NOTIFY_API_KEY doivent être définies.');

const res = await fetch(`${NOTIFY_URL}/events`, {
  headers: { 'X-Api-Key': NOTIFY_API_KEY },
  signal: AbortSignal.timeout(10_000),
}).catch((e) => fail(`${NOTIFY_URL} ne répond pas : ${e.cause?.message ?? e.message}`));
if (!res.ok) fail(`notify ${res.status} : ${await res.text()}`);
const { events } = await res.json();

/** Un nom qui commence par un chiffre a besoin de guillemets. */
const property = (name) => (/^\d/.test(name) ? `'${name}'` : name);
const describe = ({ event, channels, variables }) => {
  const data = variables.map((name) => `${property(name)}: NotifyValue`).join('; ');
  return `  '${event}': {
    channels: ${channels.map((channel) => `'${channel}'`).join(' | ')};
    data: ${data ? `{ ${data} }` : '{}'};
  };`;
};
const types = `// Écrit par notify-types.mjs, d'après les messages du dashboard. Ne pas modifier.
interface NotifyEvents {
${events.map(describe).join('\n')}
}
`;

// Un outil comme Prettier a pu changer les espaces et les guillemets.
const bare = (text) => text.replace(/[\s'"`;,]/g, '');
const current = existsSync(file) ? readFileSync(file, 'utf8') : '';
if (bare(current) === bare(types)) console.log(`${file} est à jour.`);
else if (values.check) fail(`${file} n'est plus à jour : relance notify-types.mjs.`);
else {
  writeFileSync(file, types);
  console.log(`${file} : ${events.length} messages.`);
}
