import { isDeepStrictEqual } from 'node:util';
import type { Pool, PoolClient } from 'pg';
import type { MessageInput } from './messages/message.js';

export interface Version {
  id: string;
  savedAt: Date;
  /** null : l'état d'avant la première version gardée. */
  savedBy: string | null;
  /** Ce qui a changé depuis la version précédente. */
  changes: string[];
}

const KEPT = 50; // par message

/** Ce qui distingue deux états d'un même message, dit comme dans l'éditeur. */
const PARTS: [string, (message: MessageInput) => unknown][] = [
  ["objet de l'email", ({ email }) => email?.title],
  ["contenu de l'email", ({ email }) => email && [email.body, email.format, email.button]],
  ['push', ({ push }) => push],
  ['cloche', ({ inbox }) => inbox],
  ['page à ouvrir', ({ link }) => link],
  ['horaires', ({ anytime }) => anytime],
  ['refus possible', ({ label }) => label],
  ['regroupement', ({ group }) => group ?? null], // absent des versions d'avant ce réglage
];

export const differences = (a: MessageInput, b: MessageInput): string[] =>
  PARTS.filter(([, part]) => !isDeepStrictEqual(part(a), part(b))).map(([name]) => name);

/** Garde l'état d'un message. S'il n'a pas changé, il n'y a rien à garder. */
export async function remember(
  tx: PoolClient,
  app: string,
  event: string,
  { group, ...message }: MessageInput,
  by: string | null,
) {
  // Sans regroupement, rien n'est noté : les versions d'avant ce réglage restent identiques.
  const content = group ? { group, ...message } : message;
  await tx.query(
    `INSERT INTO message_versions (app_id, event, content, saved_by)
     SELECT $1, $2, $3::jsonb, $4 WHERE $3::jsonb IS DISTINCT FROM (
       SELECT content FROM message_versions WHERE app_id = $1 AND event = $2
       ORDER BY id DESC LIMIT 1)`,
    [app, event, JSON.stringify(content), by],
  );
  await tx.query(
    `DELETE FROM message_versions WHERE app_id = $1 AND event = $2 AND id <= (
       SELECT id FROM message_versions WHERE app_id = $1 AND event = $2
       ORDER BY id DESC OFFSET ${KEPT} LIMIT 1)`,
    [app, event],
  );
}

/** De la plus récente à la plus ancienne. */
export async function listVersions(db: Pool, app: string, event: string): Promise<Version[]> {
  const { rows } = await db.query<Omit<Version, 'changes'> & { content: MessageInput }>(
    `SELECT id, saved_at AS "savedAt", saved_by AS "savedBy", content
     FROM message_versions WHERE app_id = $1 AND event = $2 ORDER BY id DESC`,
    [app, event],
  );
  return rows.map(({ content, ...version }, i) => ({
    ...version,
    changes: rows[i + 1] ? differences(content, rows[i + 1].content) : [],
  }));
}

export async function readVersion(
  db: Pool,
  app: string,
  event: string,
  id: string,
): Promise<MessageInput | undefined> {
  const { rows } = await db.query<{ content: MessageInput }>(
    'SELECT content FROM message_versions WHERE app_id = $1 AND event = $2 AND id = $3',
    [app, event, id],
  );
  return rows[0]?.content;
}
