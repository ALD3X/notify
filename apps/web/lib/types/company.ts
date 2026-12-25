/** Le compte d'entreprise qui ouvre le dashboard. Son secret ne sort jamais de l'API. */
export interface SsoLink {
  issuer: string;
  clientId: string;
  name: string;
  /** AAAA-MM-JJ, ou null s'il n'expire pas. */
  expiresOn: string | null;
  /** Les mots de passe ne marchent plus. */
  required: boolean;
  testedAt: string | null;
  savedAt: string;
  savedBy: string;
}

export interface Sso {
  /** Celui qui sert à tous. */
  live: SsoLink | null;
  /** Déposé, il ne servira qu'après un essai réussi. */
  draft: SsoLink | null;
  canSave: boolean;
  /** La personne connectée : elle est déjà entrée avec ce compte, elle a un mot de passe. */
  me: { linked: boolean; password: boolean };
  /** Le nombre de personnes qui n'entrent qu'avec ce compte. */
  withoutPassword: number;
  groups: SsoGroup[];
}

/** Les membres de ce groupe reçoivent ce rôle. */
export interface SsoGroup {
  /** Tel que l'envoie le fournisseur : un identifiant, chez Microsoft. */
  group: string;
  name: string;
  /** L'identifiant du rôle. */
  role: string;
}

export interface SsoInput {
  issuer: string;
  clientId: string;
  secret?: string;
  name?: string;
  expiresOn?: string;
}

/** L'inscription du service dans l'annuaire Microsoft. Son secret ne sort jamais de l'API. */
export interface MicrosoftLink {
  tenant: string;
  clientId: string;
  /** Le service dans l'annuaire, pour les commandes d'Exchange. null si Microsoft ne l'a pas dit. */
  objectId: string | null;
  /** Il peut écrire depuis toutes les boîtes de l'entreprise. */
  everywhere: boolean;
  /** Le dernier essai réussi. */
  testedAt: string | null;
  /** AAAA-MM-JJ */
  expiresOn: string;
  savedAt: string;
  savedBy: string;
}

export interface Microsoft {
  link: MicrosoftLink | null;
  /** Faux si l'API n'a pas de ENCRYPTION_KEY. */
  canSave: boolean;
  /** Le service tourne en mode simulation. */
  dryRun: boolean;
  apps: {
    id: string;
    /** Les adresses depuis lesquelles elle peut écrire. */
    senders: string[];
    /** Son expéditeur habituel, s'il passe par Microsoft. */
    sender: string | null;
  }[];
}

export interface RegistrationInput {
  tenant: string;
  clientId: string;
  /** Vide pour garder celui déjà déposé. */
  secret: string;
  expiresOn: string;
}
