import { NotFoundException } from '@nestjs/common';
import type { Permission } from '../access.js';

export const INVITATION_DAYS = 7;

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

export const noUser = (email: string) => new NotFoundException(`${email} n'a pas d'accès.`);

export const noRole = () => new NotFoundException("Ce rôle n'existe plus.");
