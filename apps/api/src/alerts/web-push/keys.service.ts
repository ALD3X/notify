import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { generateVAPIDKeys } from 'web-push';
import { SecretBox } from '../../secret-box.js';
import { parseSender } from '../../sender.js';

export const OWNER = 'web-push'; // lie la clé chiffrée à cet usage

export const NEEDS_ENCRYPTION_KEY =
  "Ajoutez d'abord la variable ENCRYPTION_KEY à l'API, comme expliqué dans le README.";

@Injectable()
export class WebPushKeys {
  private readonly box = SecretBox.fromEnv();

  constructor(private readonly db: Pool) {}

  /** À donner au navigateur pour qu'il s'abonne. null si le service ne peut pas garder de clé. */
  async publicKey(): Promise<string | null> {
    return this.box && (await this.keys(this.box)).publicKey;
  }

  /** La clé du dashboard. Elle est créée au premier besoin, puis ne change plus. */
  async keys(box: SecretBox) {
    const read = () =>
      this.db.query<{ publicKey: string; sealed: Buffer | null; from: string | null }>(
        `SELECT push_public_key AS "publicKey", push_private_key AS sealed, email_from AS "from"
         FROM settings`,
      );
    let [{ publicKey, sealed, from }] = (await read()).rows;
    // Un contact est obligatoire dans le protocole, pour joindre l'expéditeur en cas d'abus.
    const contact = `mailto:${from ? parseSender(from).email : 'notifications@example.com'}`;
    if (sealed) {
      try {
        return { publicKey, privateKey: box.open(sealed, OWNER), contact };
      } catch {
        // ENCRYPTION_KEY a changé : les abonnements faits avec l'ancienne clé sont perdus.
        await this.db.query('DELETE FROM alert_devices');
      }
    }
    const created = generateVAPIDKeys();
    // Si un autre serveur vient d'en créer une, c'est la sienne qui compte.
    await this.db.query(
      `UPDATE settings SET push_public_key = $1, push_private_key = $2
       WHERE push_private_key IS NOT DISTINCT FROM $3`,
      [created.publicKey, box.seal(created.privateKey, OWNER), sealed],
    );
    [{ publicKey, sealed }] = (await read()).rows;
    return { publicKey, privateKey: box.open(sealed!, OWNER), contact };
  }
}
