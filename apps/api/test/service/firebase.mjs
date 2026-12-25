import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Messaging } from 'firebase-admin/messaging';
import { secrets } from './state.mjs';

export const pushes = []; // appels à Firebase
export const checks = []; // envois à blanc, qui vérifient une clé déposée

/** Le fichier .json que donne la console Firebase. */
export function serviceAccount(project, name = 'test') {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    type: 'service_account',
    project_id: project,
    private_key_id: randomBytes(20).toString('hex'),
    client_email: `${name}@${project}.iam.gserviceaccount.com`,
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
}

export const saveKeyFile = (appId, project) =>
  writeFileSync(join(secrets, `${appId}.json`), JSON.stringify(serviceAccount(project)));

/** Remplace les appels du SDK Firebase. */
export function fakeMessages() {
  // L'identifiant de l'appareil décide de la réponse : "ok", "mort", "lent"
  // (échoue une fois), "lent-mort" (échoue, puis n'existe plus), "apns" ou "revoque".
  Messaging.prototype.sendEach = async function (messages) {
    const ids = messages.map((m) => m.fid ?? m.token);
    const { projectId, clientEmail } = this.app.options.credential;
    pushes.push({ ids, messages, project: projectId, account: clientEmail });
    const fail = (code) => ({ success: false, error: { code: `messaging/${code}`, message: 'détail' } });
    return {
      responses: messages.map((message, i) => {
        const attempt = pushes.filter((p) => p.ids.includes(ids[i])).length;
        if (ids[i].startsWith('lent') && attempt === 1) return fail('internal-error');
        if (ids[i].includes('mort')) {
          return fail(
            message.fid ? 'installation-id-not-registered' : 'registration-token-not-registered',
          );
        }
        if (ids[i].startsWith('apns')) return fail('third-party-auth-error');
        if (ids[i].startsWith('revoque')) {
          const message = 'failed to fetch a valid token: "invalid_grant"';
          return { success: false, error: { code: 'messaging/unknown-error', message } };
        }
        return { success: true };
      }),
    };
  };
}
