import { createHash, randomBytes } from 'node:crypto';

export const hashKey = (key: string) =>
  createHash('sha256').update(key).digest('hex');

/** Le préfixe aide à repérer une clé oubliée dans un dépôt ou dans des logs. */
export function generateKey() {
  const key = `ntf_${randomBytes(32).toString('base64url')}`;
  return { key, hint: key.slice(0, 9), hash: hashKey(key) };
}
