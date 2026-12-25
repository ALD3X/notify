import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { hashPassword } from './admin/password.js';
import { demo } from './demo.js';
import { rekey } from './rekey.js';

const usage = `Commandes :
  add-user <email>       crée un administrateur, ou change le mot de passe d'un accès,
                         et retire sa double authentification
  remove-user <email>
  allow-passwords        accepte de nouveau les mots de passe, si seul le compte de
                         l'entreprise ouvrait et qu'il ne marche plus
  rekey                  rechiffre les secrets avec ENCRYPTION_KEY, quand ENCRYPTION_KEY_OLD
                         contient l'ancienne clé
  demo                   remplit la base avec des données de test

Le reste se gère dans le dashboard : les apps, les autres personnes et leurs rôles.`;

/** Un nouvel accès créé d'ici a tous les droits : c'est le premier, ou un dépannage. */
async function addAdmin(db: Pool, email: string, passwordHash: string) {
  await db.query('INSERT INTO users (email, password_hash) VALUES ($1, $2)', [
    email,
    passwordHash,
  ]);
  await db.query(
    `WITH existing AS (
       SELECT id FROM roles WHERE admin LIMIT 1
     ), created AS (
       INSERT INTO roles (name, admin)
       SELECT 'Administrateur', true WHERE NOT EXISTS (SELECT FROM existing) RETURNING id
     )
     INSERT INTO user_roles (email, role_id)
     SELECT $1, id FROM (TABLE existing UNION ALL TABLE created) AS role`,
    [email],
  );
}

async function run(db: Pool, cmd: string, args: string[]): Promise<string> {
  if (cmd === 'add-user' && args.length === 1) {
    const email = args[0].toLowerCase();
    const password = randomBytes(15).toString('base64url');
    const hash = await hashPassword(password);
    const { rowCount: known } = await db.query(
      `UPDATE users SET password_hash = $2, totp_secret = NULL, totp_pending = NULL, totp_step = NULL,
         recovery_codes = '{}' WHERE email = $1`,
      [email, hash],
    );
    if (!known) await addAdmin(db, email, hash);
    // Un nouveau mot de passe déconnecte les sessions ouvertes.
    await db.query('DELETE FROM sessions WHERE email = $1', [email]);
    await db.query('DELETE FROM login_attempts WHERE email = $1', [email]);
    const { rowCount: closed } = await db.query('SELECT FROM sso WHERE required');
    const warning = closed
      ? "Seul le compte de l'entreprise ouvre le dashboard : lance aussi allow-passwords.\n"
      : '';
    return `${warning}Mot de passe de ${email} (affiché une seule fois) :\n${password}`;
  }

  if (cmd === 'remove-user' && args.length === 1) {
    const { rowCount } = await db.query('DELETE FROM users WHERE email = $1', [
      args[0].toLowerCase(),
    ]);
    return rowCount ? 'Accès supprimé.' : 'Aucun accès à cette adresse.';
  }

  if (cmd === 'allow-passwords' && !args.length) {
    const { rowCount } = await db.query('UPDATE sso SET required = false WHERE required');
    return rowCount
      ? 'Les mots de passe marchent de nouveau. Pour en créer un : add-user <email>.'
      : 'Les mots de passe marchaient déjà.';
  }

  if (cmd === 'rekey' && !args.length) {
    const { changed, lost } = await rekey(db);
    const summary = `Secrets rechiffrés : ${changed}.`;
    return lost.length
      ? `${summary} Illisibles avec les deux clés, à déposer de nouveau : ${lost.join(', ')}.`
      : `${summary} ENCRYPTION_KEY_OLD ne sert plus : tu peux la retirer.`;
  }

  if (cmd === 'demo') {
    await demo(db);
    return 'Données de test ajoutées : boutique, agenda, colocation.';
  }

  throw new Error(usage);
}

const [cmd, ...args] = process.argv.slice(2);
const db = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  console.log(await run(db, cmd, args));
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  await db.end();
}
