import { createHash, randomBytes } from 'node:crypto';

export const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** Un jeton impossible à deviner, et l'empreinte qui suffit à le reconnaître. */
export function newToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hash(token) };
}
