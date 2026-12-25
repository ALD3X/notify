import { cert } from 'firebase-admin/app';
import { Messaging } from 'firebase-admin/messaging';
import { checks, pushes, serviceAccount } from './firebase.mjs';
import { management } from './google.mjs';
import { websites } from './world.mjs';

/** La vérification d'une clé, et le push d'essai. */
export function fakeKeyChecks() {
  // Le nom du projet décide de la réponse de Google à la vérification d'une clé.
  Messaging.prototype.send = async function (message, dryRun) {
    const { projectId } = this.app.options.credential;
    const fail = (code, text) => Object.assign(new Error(text), { code });
    if (message.fid) {
      pushes.push({ ids: [message.fid], messages: [message], project: projectId, dryRun });
      if (message.fid.startsWith('apns')) throw fail('messaging/third-party-auth-error', 'détail');
      if (message.fid.startsWith('mort')) throw fail('messaging/installation-id-not-registered');
      return 'projects/x/messages/1';
    }
    checks.push({ project: projectId, dryRun });
    if (projectId.startsWith('revoque')) {
      throw fail('messaging/unknown-error', 'failed to fetch a valid token: "invalid_grant"');
    }
    if (projectId.startsWith('eteint')) {
      throw fail(
        'messaging/mismatched-credential',
        'Firebase Cloud Messaging API has not been used in project 1 before or it is disabled.',
      );
    }
    if (projectId.startsWith('coupure')) throw fail('app/network-error', 'ECONNREFUSED');
    return 'projects/x/messages/1';
  };
}

export function fakeTokens() {
  Object.getPrototypeOf(cert(serviceAccount('x'))).getAccessToken = async function () {
    const fail = (code, text) => Object.assign(new Error(text), { code });
    if (this.projectId === 'cle-morte') throw fail(400, 'invalid_grant: Invalid JWT Signature.');
    if (this.projectId === 'sans-reseau') throw fail('ENOTFOUND', 'getaddrinfo ENOTFOUND');
    return { access_token: `jeton-${this.projectId}`, expires_in: 3600 };
  };
}

/** Les appels vers Google et vers les sites simulés. Les autres partent vraiment. */
export function fakeFetch() {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, init) => {
    if (String(url).startsWith('https://firebase.googleapis.com/')) return management(url, init);
    const fake = Object.keys(websites).find((origin) => String(url).startsWith(origin));
    return fake ? websites[fake](url, init) : realFetch(url, init);
  };
}
