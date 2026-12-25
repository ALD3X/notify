import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV = 12;
const TAG = 16;

/** Chiffre un texte, avec une clé de 32 octets. */
export class SecretBox {
  /** previous : d'anciennes clés, qui ne servent plus qu'à lire. */
  constructor(
    private readonly key: Buffer,
    private readonly previous: Buffer[] = [],
  ) {}

  /** Pour les secrets gardés en base. Renvoie null si ENCRYPTION_KEY n'est pas définie. */
  static fromEnv(): SecretBox | null {
    const { ENCRYPTION_KEY, ENCRYPTION_KEY_OLD } = process.env;
    if (!ENCRYPTION_KEY) return null;
    return new SecretBox(
      readKey('ENCRYPTION_KEY', ENCRYPTION_KEY),
      ENCRYPTION_KEY_OLD ? [readKey('ENCRYPTION_KEY_OLD', ENCRYPTION_KEY_OLD)] : [],
    );
  }

  /** owner fait partie du sceau : recopié ailleurs, le secret est illisible. */
  seal(secret: string, owner: string): Buffer {
    const iv = randomBytes(IV);
    const cipher = createCipheriv(ALGORITHM, this.key, iv).setAAD(Buffer.from(owner));
    const data = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]);
  }

  /** Lève une erreur si ENCRYPTION_KEY a changé ou si le secret a été modifié. */
  open(sealed: Buffer, owner: string): string {
    if (!this.isCurrent(sealed, owner)) {
      for (const key of this.previous) {
        try {
          return decrypt(key, sealed, owner);
        } catch {
          // Pas celle-ci non plus. L'erreur de la clé actuelle dira pourquoi.
        }
      }
    }
    return decrypt(this.key, sealed, owner);
  }

  /** Faux s'il a été écrit avec une ancienne clé. */
  isCurrent(sealed: Buffer, owner: string): boolean {
    try {
      decrypt(this.key, sealed, owner);
      return true;
    } catch {
      return false;
    }
  }
}

function readKey(name: string, value: string): Buffer {
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32) throw new Error(`${name} doit faire 32 octets : openssl rand -base64 32`);
  return key;
}

function decrypt(key: Buffer, sealed: Buffer, owner: string): string {
  const decipher = createDecipheriv(ALGORITHM, key, sealed.subarray(0, IV), {
    authTagLength: TAG,
  })
    .setAAD(Buffer.from(owner))
    .setAuthTag(sealed.subarray(IV, IV + TAG));
  return decipher.update(sealed.subarray(IV + TAG), undefined, 'utf8') + decipher.final('utf8');
}
