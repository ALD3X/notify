import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';

/** Un fichier à joindre, tel que l'app le donne. */
export interface AttachmentInput {
  filename: string;
  /** En base64. */
  content: string;
  contentType?: string;
}

/** Un fichier prêt à partir. data est en base64. */
export interface Attachment {
  name: string;
  type: string;
  data: string;
}

interface ReadFile {
  name: string;
  type: string;
  data: Buffer;
}

const MB = 1024 * 1024;
export const MAX_FILES = 10;
export const MAX_SIZE = 5 * MB; // au total. Un lien passe mieux qu'un gros fichier
/** Graph refuse une demande de plus de 4 Mo, et le fichier y est encodé deux fois. */
export const MAX_MICROSOFT = 2 * MB;

const TYPES: Record<string, string> = {
  csv: 'text/csv',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ics: 'text/calendar',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  pdf: 'application/pdf',
  png: 'image/png',
  txt: 'text/plain',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  zip: 'application/zip',
};

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Vérifie les fichiers. microsoft : l'email part d'une boîte, où la limite est plus basse. */
export function readFiles(inputs: AttachmentInput[], microsoft: boolean): ReadFile[] {
  const files = inputs.map(({ filename, content, contentType }) => {
    if (!BASE64.test(content) || content.length % 4 !== 0) {
      throw new BadRequestException(`« ${filename} » n'est pas en base64, ou il est vide`);
    }
    const extension = filename.split('.').at(-1)!.toLowerCase();
    return {
      name: filename,
      type: contentType ?? TYPES[extension] ?? 'application/octet-stream',
      data: Buffer.from(content, 'base64'),
    };
  });
  const total = files.reduce((sum, { data }) => sum + data.length, 0);
  const max = microsoft ? MAX_MICROSOFT : MAX_SIZE;
  if (total > max) {
    throw new BadRequestException(
      `Les pièces jointes dépassent ${max / MB} Mo${microsoft ? ', la limite par Microsoft 365' : ''} : envoyez plutôt un lien`,
    );
  }
  return files;
}

/** Garde les fichiers de ces emails, une seule fois chacun. */
export async function saveFiles(tx: PoolClient, appId: string, ids: string[], files: ReadFile[]) {
  for (const [position, { name, type, data }] of files.entries()) {
    const hash = createHash('sha256').update(data).digest('hex');
    const { rows } = await tx.query<{ id: string }>(
      // created_at repart : le ménage efface un fichier ancien dont aucun email n'a besoin.
      `INSERT INTO files (app_id, hash, data) VALUES ($1, $2, $3)
       ON CONFLICT (app_id, hash) DO UPDATE SET created_at = now() RETURNING id`,
      [appId, hash, data],
    );
    await tx.query(
      `INSERT INTO notification_files (notification_id, position, name, type, size, file_id)
       SELECT id, $2, $3, $4, $5, $6 FROM unnest($1::uuid[]) AS id`,
      [ids, position, name, type, data.length, rows[0].id],
    );
  }
}

/** Les fichiers d'un email. null si l'un d'eux a été effacé : il ne doit pas partir sans. */
export async function loadFiles(db: Pool, id: string): Promise<Attachment[] | null> {
  const { rows } = await db.query<{ name: string; type: string; data: Buffer | null }>(
    `SELECT nf.name, nf.type, f.data
     FROM notification_files nf LEFT JOIN files f ON f.id = nf.file_id
     WHERE nf.notification_id = $1 ORDER BY nf.position`,
    [id],
  );
  if (rows.some(({ data }) => !data)) return null;
  return rows.map(({ name, type, data }) => ({ name, type, data: data!.toString('base64') }));
}
