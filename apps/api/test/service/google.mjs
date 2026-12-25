import assert from 'node:assert/strict';

export const registered = []; // apps enregistrées dans les projets Firebase

/** Fausse API de gestion de Firebase. Le nom du projet décide de la réponse. */
export async function management(url, { method, headers, body }) {
  const { pathname, searchParams } = new URL(url);
  const path = pathname.replace('/v1beta1/', '');
  const project = path.match(/^projects\/([\w-]+)/)?.[1];
  const reply = (status, json) => new Response(JSON.stringify(json), { status });
  const refuse = (message) => reply(403, { error: { code: 403, message } });

  if (project === 'sans-droit') return refuse('The caller does not have permission');
  if (project === 'sans-api') {
    return refuse('Firebase Management API has not been used in project 1 before or it is disabled.');
  }
  if (project === 'en-panne') throw new TypeError('fetch failed');
  if (project !== '-' && project) assert.equal(headers.Authorization, `Bearer jeton-${project}`);

  if (path.endsWith(':searchApps')) {
    // Une app par page, pour vérifier que toutes les pages sont lues.
    const page = Number(searchParams.get('pageToken'));
    const apps = registered.filter((a) => a.project === project);
    return reply(200, {
      apps: apps.slice(page, page + 1),
      ...(page + 1 < apps.length && { nextPageToken: String(page + 1) }),
    });
  }
  if (method === 'POST') {
    const { displayName, packageName, bundleId } = JSON.parse(body);
    const platform = path.match(/(web|android|ios)Apps$/)[1].toUpperCase();
    const appId = `1:${registered.length}:${platform.toLowerCase()}`;
    registered.push({ project, platform, appId, displayName, namespace: packageName ?? bundleId });
    return reply(200, { name: `operations/${registered.length - 1}` });
  }
  if (path.startsWith('operations/')) {
    const app = registered[path.split('/')[1]];
    app.polls = (app.polls ?? 0) + 1;
    return reply(200, app.polls < 2 ? { name: path } : { name: path, done: true, response: app });
  }
  const [, resource, appId] = path.match(/^projects\/-\/(\w+)\/(.+)\/config$/);
  const app = registered.find((a) => a.appId === appId);
  if (resource === 'webApps') {
    return reply(200, {
      apiKey: 'AIza-public',
      projectId: app.project,
      messagingSenderId: '1',
      appId,
      storageBucket: 'inutile',
    });
  }
  const file = `fichier de ${app.namespace}`;
  return reply(200, { configFileContents: Buffer.from(file).toString('base64') });
}
