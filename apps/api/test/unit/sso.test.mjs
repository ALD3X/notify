import assert from 'node:assert/strict';
import { test } from 'node:test';
import { companyEmail, readIssuer } from '../../dist/admin/sso.service.js';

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

test('refuse une adresse qui ouvrirait la porte à tout le monde', () => {
  assert.equal(readIssuer(` ${MICROSOFT}/.well-known/openid-configuration `), MICROSOFT);
  assert.equal(readIssuer(GOOGLE), GOOGLE);
  const tenant = (id) => `https://login.microsoftonline.com/${id}/v2.0`;
  for (const id of ['common', 'organizations', 'consumers', 'exemple.fr', '9188040d-6c67-4c5b-b112-36a304b66dad']) {
    assert.throws(() => readIssuer(tenant(id)), /l'annuaire de votre entreprise/, id);
  }
  for (const issuer of ['microsoft', 'http://sso.exemple.fr', 'https://a:b@sso.exemple.fr', `${GOOGLE}?x`]) {
    assert.throws(() => readIssuer(issuer), /commence par https/, issuer);
  }
});
