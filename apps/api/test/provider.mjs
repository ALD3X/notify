// Un faux fournisseur OpenID Connect. Il connecte tout le monde, sous l'identité de `person`.
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

export async function fakeProvider({ port = 0, clientId = 'notify', secret = 'secret' } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const codes = new Map();
  const fake = { person: {}, claims: {}, signer: privateKey, secret, url: '', close: () => server.close() };

  const token = (nonce) => {
    const now = Math.floor(Date.now() / 1_000);
    const claims = { iss: fake.url, aud: clientId, iat: now, exp: now + 300, nonce, ...fake.person, ...fake.claims };
    const signed = `${encode({ alg: 'RS256', kid: 'k1', typ: 'JWT' })}.${encode(claims)}`;
    return `${signed}.${sign('sha256', Buffer.from(signed), fake.signer).toString('base64url')}`;
  };
  const server = createServer(async (req, res) => {
    const { pathname, searchParams } = new URL(req.url, fake.url);
    const json = (status, body) =>
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    if (pathname === '/.well-known/openid-configuration') {
      return json(200, {
        issuer: fake.url,
        authorization_endpoint: `${fake.url}/authorize`,
        token_endpoint: `${fake.url}/token`,
        jwks_uri: `${fake.url}/keys`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
      });
    }
    if (pathname === '/keys') {
      return json(200, { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] });
    }
    if (pathname === '/authorize') {
      const code = randomUUID();
      codes.set(code, Object.fromEntries(searchParams));
      const back = new URL(searchParams.get('redirect_uri'));
      back.search = new URLSearchParams({ code, state: searchParams.get('state') });
      return res.writeHead(302, { Location: back.href }).end();
    }
    // /token
    const form = new URLSearchParams(await text(req));
    const asked = codes.get(form.get('code'));
    codes.delete(form.get('code')); // un code ne sert qu'une fois
    const proof = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
    if (form.get('client_secret') !== fake.secret) {
      return json(401, { error: 'invalid_client', error_description: 'clé expirée' });
    }
    const valid =
      asked?.redirect_uri === form.get('redirect_uri') && asked.code_challenge === proof;
    if (!valid) return json(400, { error: 'invalid_grant' });
    return json(200, { access_token: 'x', token_type: 'Bearer', id_token: token(asked.nonce) });
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  fake.url = `http://127.0.0.1:${server.address().port}`;
  return fake;
}
