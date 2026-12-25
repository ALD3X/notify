import { Injectable } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';
import type { Permission } from '../access.js';
import { noRole, type Role, type RoleInput } from './account.js';
import { AccessChanges } from './changes.service.js';

@Injectable()
export class RolesService {
  constructor(
    private readonly db: Pool,
    private readonly changes: AccessChanges,
  ) {}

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

  createRole(author: string, { name, admin, permissions }: RoleInput): Promise<{ id: string }> {
    return this.changes.change(author, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        'INSERT INTO roles (name, admin) VALUES ($1, $2) RETURNING id',
        [name, admin],
      );
      await this.grant(tx, rows[0].id, permissions);
      return rows[0];
    });
  }

  updateRole(author: string, id: string, { name, admin, permissions }: RoleInput) {
    return this.changes.change(author, async (tx) => {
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
    return this.changes.change(author, async (tx) => {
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
}
