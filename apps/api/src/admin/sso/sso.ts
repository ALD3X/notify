import { HttpException } from '@nestjs/common';

/** Ce que le navigateur garde pendant qu'il est chez le fournisseur. */
export interface Flow {
  state: string;
  nonce: string;
  verifier: string;
}

/**
 * Le dashboard a une phrase pour chacun. outside : le compte n'est pas de l'entreprise. unknown : la
 * personne n'a pas été invitée. taken : son adresse appartenait à une autre. Pendant un essai
 * seulement, secret : le fournisseur le refuse, et other : ce compte n'est pas celui de la personne.
 */
export type Refusal = 'canceled' | 'failed' | 'outside' | 'unknown' | 'taken' | 'down' | 'secret' | 'other';

export interface SsoInput {
  issuer: string;
  clientId: string;
  /** Absent : celui déjà déposé, pour corriger le reste. */
  secret?: string;
  /** Pour un fournisseur que le service ne connaît pas. */
  name?: string;
  /** AAAA-MM-JJ */
  expiresOn?: string;
}

/** Ce que le dashboard montre. Le secret ne ressort jamais. */
export interface SsoLink {
  issuer: string;
  clientId: string;
  name: string;
  expiresOn: string | null;
  required: boolean;
  testedAt: Date | null;
  savedAt: Date;
  savedBy: string;
}

/** Les membres de ce groupe reçoivent ce rôle. */
export interface SsoGroup {
  /** Tel que l'envoie le fournisseur. */
  group: string;
  name: string;
  role: string;
}

export interface Provider {
  issuer: string;
  clientId: string;
  sealed: Buffer;
}

export type State = 'draft' | 'live';

export const GOOGLE = 'https://accounts.google.com';

export const MICROSOFT = 'login.microsoftonline.com';

export const NAMES: Record<string, string> = { [MICROSOFT]: 'Microsoft', 'accounts.google.com': 'Google' };

/** L'annuaire de tous les comptes personnels de Microsoft. */
export const PERSONAL = '9188040d-6c67-4c5b-b112-36a304b66dad';

export const LOCAL = ['localhost', '127.0.0.1']; // pour les tests

export const OWNER = 'compte entreprise'; // une app ne peut pas porter ce nom : il contient une espace

export const TIMEOUT = 10; // secondes

/** Se reconnecter ne coûte qu'un clic, et une personne partie perd son accès en un jour. */
export const SESSION_DAYS = 1;

export const refuse = (code: Refusal) => new HttpException({ message: code, code }, code === 'down' ? 503 : 403);
