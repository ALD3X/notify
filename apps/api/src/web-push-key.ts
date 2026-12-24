import { BadRequestException } from '@nestjs/common';

/**
 * La clé publique Web Push est un point P-256 : 65 octets dont le premier vaut 4, soit
 * 87 caractères qui commencent par B. Les erreurs s'affichent telles quelles.
 */
export function parseWebPushKey(text: string): string {
  const key = text.trim();
  const bytes = Buffer.from(key, 'base64url');
  if (bytes.length === 32) {
    throw new BadRequestException(
      "C'est la clé privée. Copiez l'autre, qui commence par B et fait 87 caractères.",
    );
  }
  if (bytes.length !== 65 || bytes[0] !== 4 || bytes.toString('base64url') !== key) {
    throw new BadRequestException(
      'Cette clé est incomplète. Elle commence par B et fait 87 caractères.',
    );
  }
  return key;
}
