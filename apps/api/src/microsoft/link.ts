/** Ce que le dashboard montre de l'inscription. Son secret ne ressort jamais. */
export interface MicrosoftLink {
  tenant: string;
  clientId: string;
  objectId: string | null;
  /** Il peut écrire depuis toutes les boîtes de l'entreprise. */
  everywhere: boolean;
  /** Le dernier essai réussi. */
  testedAt: Date | null;
  /** AAAA-MM-JJ */
  expiresOn: string;
  savedAt: Date;
  savedBy: string;
}

export interface RegistrationInput {
  tenant: string;
  clientId: string;
  /** Absent : celui déjà déposé, pour corriger le reste. */
  secret?: string;
  expiresOn: string;
}
