import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { companyEmail, SsoService } from '../../dist/admin/sso.service.js';

const MICROSOFT = 'https://login.microsoftonline.com/11111111-2222-3333-4444-555555555555/v2.0';
const GOOGLE = 'https://accounts.google.com';

test("n'accepte que les adresses dont le fournisseur répond", () => {
  const email = 'Lea@DVGroup.fr';
  const cases = [
    [{ iss: MICROSOFT, email }, 'lea@dvgroup.fr'],
    [{ iss: MICROSOFT, preferred_username: email }, 'lea@dvgroup.fr'],
    // Un invité, dont l'annuaire d'origine choisit l'adresse
    [{ iss: MICROSOFT, email, idp: 'https://sts.windows.net/pirate/' }, null],
    [{ iss: MICROSOFT, preferred_username: 'lea' }, null],
    [{ iss: GOOGLE, email, email_verified: true, hd: 'dvgroup.fr' }, 'lea@dvgroup.fr'],
    // Un compte Google personnel, créé avec une adresse de l'entreprise
    [{ iss: GOOGLE, email, email_verified: true }, null],
    [{ iss: GOOGLE, email, email_verified: false, hd: 'dvgroup.fr' }, null],
    [{ iss: 'https://sso.exemple.fr', email, email_verified: false }, null],
    [{ iss: 'https://sso.exemple.fr' }, null],
  ];
  for (const [claims, expected] of cases) {
    assert.equal(companyEmail(claims), expected, JSON.stringify(claims));
  }
});

const names = ['OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_NAME', 'OIDC_ONLY'];
afterEach(() => names.forEach((name) => delete process.env[name]));
const service = (env, passwords = true) => {
  Object.assign(process.env, env);
  return new SsoService({}, { passwords }, {});
};

test('refuse au démarrage un réglage qui ouvrirait la porte, ou qui la fermerait à tous', () => {
  const client = { OIDC_CLIENT_ID: 'x' };
  for (const tenant of ['common', 'organizations', 'consumers']) {
    const env = { ...client, OIDC_ISSUER: `https://login.microsoftonline.com/${tenant}/v2.0` };
    assert.throws(() => service(env), /doit désigner l'annuaire/);
  }
  assert.throws(() => service({ ...client, OIDC_ISSUER: 'microsoft' }), /Invalid URL/);
  delete process.env.OIDC_ISSUER;
  assert.throws(() => service({}, false), /demande aussi OIDC_ISSUER/);
});

test('la page de connexion propose le fournisseur par son nom', () => {
  assert.deepEqual(service({}).options(), { sso: null, passwords: true });
  const client = { OIDC_CLIENT_ID: 'x' };
  assert.equal(service({ ...client, OIDC_ISSUER: MICROSOFT }).options().sso, 'Microsoft');
  assert.equal(service({ ...client, OIDC_ISSUER: GOOGLE }).options().sso, 'Google');
  assert.equal(service({ ...client, OIDC_ISSUER: 'https://sso.exemple.fr' }).options().sso, 'votre compte');
  assert.equal(service({ OIDC_NAME: 'DVGroup' }).options().sso, 'DVGroup');
});
