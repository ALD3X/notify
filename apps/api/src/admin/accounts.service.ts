import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';
import { LOCKS, transaction } from '../db.js';
import type { Permission } from './access.js';
import { newToken } from './auth.service.js';

const INVITATION_DAYS = 7;

export interface RoleInput {
  name: string;
  admin: boolean;
  permissions: Permission[];
}

export interface Role extends RoleInput {
  id: string;
  /** Les personnes qui l'ont. */
  users: string[];
}

export interface User {
  email: string;
  roles: string[];
  /** Parmi eux, ceux que lui donne un groupe de l'entreprise. */
  groupRoles: string[];
  /** Son compte local demande un second facteur. */
  twoFactor: boolean;
  /** Faux tant que la personne n'est jamais venue. */
  active: boolean;
  /** Se connecte avec le compte de l'entreprise. */
  sso: boolean;
  /** Fin de validité de son lien, s'il n'a pas encore servi. */
  invitedUntil: Date | null;
  lastLoginAt: Date | null;
}

export interface Invitation {
  /** Lisible ici seulement : la base n'en garde que l'empreinte. */
  token: string;
  expiresAt: Date;
}

const noUser = (email: string) => new NotFoundException(`${email} n'a pas d'accès.`);
const noRole = () => new NotFoundException("Ce rôle n'existe plus.");

/** Les personnes qui ont accès au dashboard, et leurs rôles. */
@Injectable()
export class AccountsService {
  constructor(private readonly db: Pool) {}

  async users(): Promise<User[]> {
    const { rows } = await this.db.query<User>(
      // Changer de fournisseur délie les comptes : qui est déjà venu n'est pas pour autant nouveau.
      `SELECT u.email, u.password_hash IS NOT NULL OR u.sso_subject IS NOT NULL
           OR (u.last_login_at IS NOT NULL AND i.email IS NULL) AS active,
         u.sso_subject IS NOT NULL AS sso,
         i.expires_at AS "invitedUntil", u.last_login_at AS "lastLoginAt",
         ARRAY(SELECT role_id::text FROM user_roles ur WHERE ur.email = u.email) AS roles,
         ARRAY(SELECT role_id::text FROM user_roles ur WHERE ur.email = u.email AND ur.by_group)
           AS "groupRoles",
         u.totp_secret IS NOT NULL AS "twoFactor"
       FROM users u LEFT JOIN invitations i USING (email)
       ORDER BY u.email`,
    );
    return rows;
  }

  async roles(): Promise<Role[]> {
    const { rows } = await this.db.query<Role>(
      `SELECT r.id, r.name, r.admin,
         ARRAY(SELECT email FROM user_roles ur WHERE ur.role_id = r.id ORDER BY email) AS users,
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object('app', p.app_id, 'read', p.can_read,
             'write', p.can_write, 'delete', p.can_delete) ORDER BY p.app_id NULLS FIRST)
           FROM permissions p WHERE p.role_id = r.id
         ), '[]') AS permissions
       FROM roles r ORDER BY r.admin DESC, lower(r.name)`,
    );
    return rows;
  }

  invite(author: string, email: string, roles: string[]): Promise<Invitation> {
    return this.change(author, async (tx) => {
      const { rowCount } = await tx.query(
        'INSERT INTO users (email) VALUES ($1) ON CONFLICT DO NOTHING',
        [email],
      );
      if (!rowCount) throw new ConflictException(`${email} a déjà un accès.`);
      await this.assign(tx, email, roles);
      return this.newInvitation(tx, email);
    });
  }

  setRoles(author: string, email: string, roles: string[]) {
    return this.change(author, async (tx) => {
      const { rowCount } = await tx.query('SELECT 1 FROM users WHERE email = $1', [email]);
      if (!rowCount) throw noUser(email);
      await this.assign(tx, email, roles);
    });
  }

  /**
   * L'ancien mot de passe cesse de fonctionner, et la personne est déconnectée partout. Son
   * compte d'entreprise se relie de nouveau à sa prochaine connexion.
   */
  reset(author: string, email: string): Promise<Invitation> {
    if (author === email) {
      throw new ConflictException('Changez votre mot de passe depuis la page « Mon compte ».');
    }
    return this.change(author, async (tx) => {
      const { rowCount } = await tx.query(
        `UPDATE users SET password_hash = NULL, sso_subject = NULL, totp_secret = NULL,
           totp_pending = NULL, totp_step = NULL, recovery_codes = '{}' WHERE email = $1`,
        [email],
      );
      if (!rowCount) throw noUser(email);
      await tx.query('DELETE FROM sessions WHERE email = $1', [email]);
      return this.newInvitation(tx, email);
    });
  }

  removeUser(author: string, email: string) {
    return this.change(author, async (tx) => {
      const { rowCount } = await tx.query('DELETE FROM users WHERE email = $1', [email]);
      if (!rowCount) throw noUser(email);
    });
  }

  createRole(author: string, { name, admin, permissions }: RoleInput): Promise<{ id: string }> {
    return this.change(author, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        'INSERT INTO roles (name, admin) VALUES ($1, $2) RETURNING id',
        [name, admin],
      );
      await this.grant(tx, rows[0].id, permissions);
      return rows[0];
    });
  }

  updateRole(author: string, id: string, { name, admin, permissions }: RoleInput) {
    return this.change(author, async (tx) => {
      const { rowCount } = await tx.query(
        'UPDATE roles SET name = $2, admin = $3 WHERE id = $1',
        [id, name, admin],
      );
      if (!rowCount) throw noRole();
      await tx.query('DELETE FROM permissions WHERE role_id = $1', [id]);
      await this.grant(tx, id, permissions);
    });
  }

  /** Les personnes qui l'avaient perdent ses droits. Renvoie son nom. */
  removeRole(author: string, id: string): Promise<string> {
    return this.change(author, async (tx) => {
      const { rows } = await tx.query<{ name: string }>(
        'DELETE FROM roles WHERE id = $1 RETURNING name',
        [id],
      );
      if (!rows[0]) throw noRole();
      return rows[0].name;
    });
  }

  async roleNames(ids: string[]): Promise<string> {
    const { rows } = await this.db.query<{ names: string | null }>(
      "SELECT string_agg(name, ', ' ORDER BY lower(name)) AS names FROM roles WHERE id = ANY($1)",
      [ids],
    );
    return rows[0].names ?? 'aucun rôle';
  }

  /**
   * Les changements d'accès se font un par un, et jamais au prix de l'accès de leur
   * auteur. Il reste ainsi toujours un administrateur, même si deux d'entre eux se
   * retirent l'un l'autre au même instant.
   */
  private async change<T>(author: string, work: (tx: PoolClient) => Promise<T>): Promise<T> {
    try {
      return await transaction(this.db, async (tx) => {
        await tx.query('SELECT pg_advisory_xact_lock($1)', [LOCKS.accounts]);
        const result = await work(tx);
        const { rowCount } = await tx.query(
          `SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
           WHERE ur.email = $1 AND r.admin`,
          [author],
        );
        if (!rowCount) {
          throw new ConflictException(
            'Vous ne seriez plus administrateur. Demandez ce changement à un autre administrateur.',
          );
        }
        return result;
      });
    } catch (e) {
      if ((e as { constraint?: string }).constraint === 'roles_name') {
        throw new ConflictException('Un autre rôle porte déjà ce nom.');
      }
      throw e;
    }
  }

  /** Les rôles donnés à la main. Ceux d'un groupe changent avec lui, chez le fournisseur. */
  private async assign(tx: PoolClient, email: string, roles: string[]) {
    await tx.query('DELETE FROM user_roles WHERE email = $1 AND NOT by_group', [email]);
    await tx.query(
      `INSERT INTO user_roles (email, role_id) SELECT $1, id FROM roles WHERE id = ANY($2)
       ON CONFLICT DO NOTHING`,
      [email, roles],
    );
  }

  /** Écrire ou supprimer sans lire n'aurait pas de sens : l'un donne toujours l'autre. */
  private async grant(tx: PoolClient, role: string, permissions: Permission[]) {
    await tx.query(
      `INSERT INTO permissions (role_id, app_id, can_read, can_write, can_delete)
       SELECT $1, p.app, true, bool_or(p."write"), bool_or(p."delete")
       FROM jsonb_to_recordset($2) AS p (app text, "read" boolean, "write" boolean, "delete" boolean)
       WHERE (p."read" OR p."write" OR p."delete")
         AND (p.app IS NULL OR p.app IN (SELECT id FROM apps))
       GROUP BY p.app`,
      [role, JSON.stringify(permissions)],
    );
  }

  private async newInvitation(tx: PoolClient, email: string): Promise<Invitation> {
    const { token, hash } = newToken();
    const { rows } = await tx.query<{ expiresAt: Date }>(
      `INSERT INTO invitations (email, token_hash, expires_at)
       VALUES ($1, $2, now() + make_interval(days => $3))
       ON CONFLICT (email) DO UPDATE
         SET token_hash = EXCLUDED.token_hash, expires_at = EXCLUDED.expires_at
       RETURNING expires_at AS "expiresAt"`,
      [email, hash, INVITATION_DAYS],
    );
    return { token, ...rows[0] };
  }
}
