import { CLIENT_ID, encode, OBJECT_ID, TENANT } from './microsoft-registration.mjs';

/** Donne un jeton au service, s'il présente les bons identifiants. */
export function giveToken(microsoft, tenant, body, reply) {
  const form = new URLSearchParams(body);
  const refuse = (code, description) =>
    reply(code === 7000215 || code === 7000222 ? 401 : 400, {
      error: 'invalid_client',
      error_description: `AADSTS${code}: ${description} Trace ID: 0001 Correlation ID: 0002 Timestamp: x`,
      error_codes: [code],
    });
  if (tenant !== TENANT) return refuse(90002, `Tenant '${tenant}' not found.`);
  if (form.get('client_id') !== CLIENT_ID) return refuse(700016, 'Application was not found.');
  if (form.get('client_secret') !== microsoft.secret) return refuse(7000215, 'Invalid client secret provided.');
  const token = `${encode({ alg: 'none' })}.${encode({ oid: OBJECT_ID, roles: microsoft.roles, n: microsoft.tokens.length })}.x`;
  microsoft.tokens.push({ token, scope: form.get('scope'), grant: form.get('grant_type') });
  return reply(200, { token_type: 'Bearer', expires_in: microsoft.lifetime, access_token: token });
}
