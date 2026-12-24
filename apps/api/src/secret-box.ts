import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV = 12;
const TAG = 16;

/** Chiffre un texte, avec une clé de 32 octets. */
export class SecretBox {
  constructor(private readonly key: Buffer) {}

  /** Pour les secrets gardés en base. Renvoie null si ENCRYPTION_KEY n'est pas définie. */
  static fromEnv(): SecretBox | null {
    const { ENCRYPTION_KEY } = process.env;
    if (!ENCRYPTION_KEY) return null;
    const key = Buffer.from(ENCRYPTION_KEY, 'base64');
    if (key.length !== 32) {
      throw new Error('ENCRYPTION_KEY doit faire 32 octets : openssl rand -base64 32');
    }
    return new SecretBox(key);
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
    const decipher = createDecipheriv(ALGORITHM, this.key, sealed.subarray(0, IV), {
      authTagLength: TAG,
    })
      .setAAD(Buffer.from(owner))
      .setAuthTag(sealed.subarray(IV, IV + TAG));
    return decipher.update(sealed.subarray(IV + TAG), undefined, 'utf8') + decipher.final('utf8');
  }
}
