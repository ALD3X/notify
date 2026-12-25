import { text } from './form-data';

export interface Sender {
  senderName: string;
  senderEmail: string;
}

export const readSender = (form: FormData): Sender => ({
  senderName: text(form, 'senderName'),
  senderEmail: text(form, 'senderEmail'),
});
