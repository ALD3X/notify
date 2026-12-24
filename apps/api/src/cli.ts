import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { hashPassword } from './admin/password.js';
import { demo } from './demo.js';

const usage = `Commandes :
  add-user <email>       crée un accès au dashboard, ou change son mot de passe
  remove-user <email>
  demo                   remplit la base avec des données de test

Les apps, leurs clés et leurs messages se gèrent dans le dashboard.`;

async function run(db: Pool, cmd: string, args: string[]): Promise<string> {
  if (cmd === 'add-user' && args.length === 1) {
    const email = args[0].toLowerCase();
    const password = randomBytes(15).toString('base64url');
    await db.query(
      `INSERT INTO users (email, password_hash) VALUES ($1, $2)
       ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
      [email, await hashPassword(password)],
    );
    // Un nouveau mot de passe déconnecte les sessions ouvertes.
    await db.query('DELETE FROM sessions WHERE email = $1', [email]);
    await db.query('DELETE FROM login_attempts WHERE email = $1', [email]);
    return `Mot de passe de ${email} (affiché une seule fois) :\n${password}`;
  }

  if (cmd === 'remove-user' && args.length === 1) {
    const { rowCount } = await db.query('DELETE FROM users WHERE email = $1', [
      args[0].toLowerCase(),
    ]);
    return rowCount ? 'Accès supprimé.' : 'Aucun accès à cette adresse.';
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
