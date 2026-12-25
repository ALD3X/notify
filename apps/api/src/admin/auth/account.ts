import { Access } from '../access.js';

export interface Account {
  email: string;
  /** Faux si elle ne se connecte qu'avec le compte de l'entreprise. */
  password: boolean;
  access: Access;
}
