import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';

/** Faux Teams, faux Slack et autres outils. L'adresse décide de la réponse. */
const outside = []; // appels reçus : { path, body }
export const world = createServer(async (req, res) => {
  const body = await text(req);
  outside.push({ path: req.url, body: body && JSON.parse(body) });
  res.writeHead(req.url.startsWith('/panne') ? 500 : 202).end('réponse du salon');
});
export const worldUrl = (path) => `http://127.0.0.1:${world.address().port}${path}`;
export const callsTo = (path) => outside.filter((call) => call.path === path).map((call) => call.body);

/** Des sites simulés par un test, par début d'adresse : (url, init) => Response. */
export const websites = {};
