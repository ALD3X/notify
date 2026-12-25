/** Des ports à part : un service lancé à la main peut tourner en même temps. */
export const DASHBOARD = 'http://localhost:4101';
export const API = 'http://localhost:4100';
/** Ce que les tests ont besoin de savoir : l'accès créé, et les emails reçus par « SendGrid ». */
export const STATE = 'http://localhost:4102';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface State {
  email: string;
  password: string;
  mails: Mail[];
}
