import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { MailError } from './mail-error.js';
import type { Mail } from './mail.js';
import { sendByMicrosoft } from './microsoft.js';
import { refuse } from './microsoft/refuse.js';
import { MicrosoftRegistration } from './microsoft/registration.service.js';
import { type Registration, requestToken, type Token } from './microsoft/token.js';
import { MailboxTurns } from './microsoft/turns.service.js';
import { escapeHtml } from './render.js';

export const EARLY = 5 * 60; // secondes : un jeton se renouvelle un peu avant sa fin

/** SQL : le message (alias n) de l'app (alias a) passe par Microsoft 365. */
export const BY_MICROSOFT =
  "(n.channel = 'email' AND (n.sender IS NOT NULL OR a.email_provider = 'microsoft'))";

/** Les emails qui partent de la boîte d'une personne ou d'une adresse partagée. */
@Injectable()
export class MicrosoftService {
  private held?: { savedAt: number; until: number; token: Promise<Token> };

  constructor(
    private readonly db: Pool,
    private readonly registrations: MicrosoftRegistration,
    private readonly turns: MailboxTurns,
  ) {}

  /** Un vrai email, pour vérifier que Microsoft laisse le service écrire depuis cette boîte. */
  async test(from: string, to: string) {
    // Un nouveau jeton : les droits ont peut-être changé depuis le précédent.
    this.held = undefined;
    const { savedAt, ...registration } = await this.registrations.registration().catch(refuse);
    const { objectId, everywhere } = await this.token(savedAt, registration).catch(refuse);
    await this.db.query('UPDATE microsoft SET object_id = $1, everywhere = $2', [
      objectId,
      everywhere,
    ]);
    const text = `Cet email est parti de ${from} par Microsoft 365. ${to} l'a demandé depuis le dashboard des notifications.`;
    await this.send(from, {
      to,
      from,
      subject: 'Essai de Microsoft 365',
      text,
      html: `<p>${escapeHtml(text)}</p>`,
      category: 'essai',
    }).catch(refuse);
    await this.db.query('UPDATE microsoft SET tested_at = now()');
  }

  /** Envoie depuis cette boîte, ou lève une MailError. */
  async send(mailbox: string, mail: Mail): Promise<void> {
    const { savedAt, ...registration } = await this.registrations.registration();
    const token = this.token(savedAt, registration);
    const { value } = await token;
    try {
      await sendByMicrosoft(value, mailbox, mail);
    } catch (e) {
      const { status, retryAfter } = e as MailError;
      if (retryAfter) await this.turns.slowDown(mailbox, retryAfter);
      if (status !== 401) throw e;
      // Un jeton peut être révoqué avant l'heure. Un neuf dit si c'est la boîte qui est refusée.
      if (this.held?.token === token) this.held = undefined;
      const renewed = await this.token(savedAt, registration);
      await sendByMicrosoft(renewed.value, mailbox, mail);
    }
  }

  /** Un jeton sert à tous les emails pendant une heure. Un refus est retenu quelques secondes. */
  private token(savedAt: Date, registration: Registration): Promise<Token> {
    const at = savedAt.getTime();
    if (this.held?.savedAt === at && Date.now() < this.held.until) return this.held.token;
    const held = { savedAt: at, until: Infinity, token: requestToken(registration) };
    this.held = held;
    held.token.then(
      ({ lifetime }) => (held.until = Date.now() + (lifetime - EARLY) * 1_000),
      () => (held.until = Date.now() + 5_000),
    );
    return held.token;
  }
}
