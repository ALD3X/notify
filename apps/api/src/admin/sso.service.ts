import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { isEmail } from 'class-validator';
import * as oidc from 'openid-client';
import { Pool, type PoolClient } from 'pg';
import { AlertsService } from '../alerts/alerts.service.js';
import { timezone } from '../config.js';
import { LOCKS, transaction } from '../db.js';
import { SecretBox } from '../secret-box.js';
import { AuthService } from './auth.service.js';
import { HistoryService } from './history.service.js';
import type { Session } from './session.js';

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
type Refusal = 'canceled' | 'failed' | 'outside' | 'unknown' | 'taken' | 'down' | 'secret' | 'other';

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

interface Provider {
  issuer: string;
  clientId: string;
  sealed: Buffer;
}
type State = 'draft' | 'live';

const GOOGLE = 'https://accounts.google.com';
const MICROSOFT = 'login.microsoftonline.com';
const NAMES: Record<string, string> = { [MICROSOFT]: 'Microsoft', 'accounts.google.com': 'Google' };
/** L'annuaire de tous les comptes personnels de Microsoft. */
const PERSONAL = '9188040d-6c67-4c5b-b112-36a304b66dad';
const LOCAL = ['localhost', '127.0.0.1']; // pour les tests

const OWNER = 'compte entreprise'; // une app ne peut pas porter ce nom : il contient une espace
const TIMEOUT = 10; // secondes
/** Se reconnecter ne coûte qu'un clic, et une personne partie perd son accès en un jour. */
const SESSION_DAYS = 1;

const refuse = (code: Refusal) => new HttpException({ message: code, code }, code === 'down' ? 503 : 403);

/** La connexion avec le compte de l'entreprise (OpenID Connect), réglée dans le dashboard. */
@Injectable()
export class SsoService {
  private readonly log = new Logger('sso');
  private readonly box = SecretBox.fromEnv();
  private held?: { key: string; config: Promise<oidc.Configuration> };

  constructor(
    private readonly db: Pool,
    private readonly auth: AuthService,
    private readonly alerts: AlertsService,
    private readonly history: HistoryService,
  ) {
    // Surtout OIDC_ONLY : sans ce message, une mise à jour rouvrirait les mots de passe en silence.
    if (process.env.OIDC_ISSUER || process.env.OIDC_ONLY === 'true') {
      this.log.warn(
        "Les variables OIDC_ ne servent plus : réglez la connexion d'entreprise dans le dashboard, « Administration », « Connexion ».",
      );
    }
  }

  /** Sans ENCRYPTION_KEY, le dashboard ne peut pas garder de secret. */
  get canSave() {
    return this.box !== null;
  }

  /** Ce que propose la page de connexion. sso : le nom du fournisseur. */
  async options(): Promise<{ sso: string | null; passwords: boolean }> {
    const { rows } = await this.db.query<{ name: string; required: boolean }>(
      "SELECT name, required FROM sso WHERE state = 'live'",
    );
    return { sso: rows[0]?.name ?? null, passwords: !rows[0]?.required };
  }

  // --- Réglages ---

  async links(): Promise<Record<State, SsoLink | null>> {
    const { rows } = await this.db.query<SsoLink & { state: State }>(
      `SELECT state, issuer, client_id AS "clientId", name, required,
         to_char(expires_on, 'YYYY-MM-DD') AS "expiresOn", tested_at AS "testedAt",
         saved_at AS "savedAt", saved_by AS "savedBy"
       FROM sso`,
    );
    const of = (wanted: State) => {
      const row = rows.find(({ state }) => state === wanted);
      if (!row) return null;
      const { state, ...link } = row;
      return link;
    };
    return { live: of('live'), draft: of('draft') };
  }

  /** Cette personne s'est déjà connectée avec ce compte. */
  async linked(email: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      'SELECT FROM users WHERE email = $1 AND sso_subject IS NOT NULL',
      [email],
    );
    return Boolean(rowCount);
  }

  /** Les personnes qui ne pourraient plus entrer sans ce compte. */
  async withoutPassword(): Promise<number> {
    const { rows } = await this.db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM users
       WHERE password_hash IS NULL AND (sso_subject IS NOT NULL OR last_login_at IS NOT NULL)`,
    );
    return rows[0].count;
  }

  /**
   * Vérifie les réglages chez le fournisseur, puis les garde. Rien ne change pour personne avant un
   * essai réussi : une erreur ici ne doit fermer la porte à personne. Renvoie vrai si c'est inutile,
   * car seuls le nom ou la date ont changé.
   */
  async save(input: SsoInput, savedBy: string): Promise<boolean> {
    if (!this.box) {
      throw new BadRequestException(
        "Ajoutez d'abord la variable ENCRYPTION_KEY à l'API, comme expliqué dans le README.",
      );
    }
    const issuer = readIssuer(input.issuer);
    const { clientId, expiresOn = null } = input;
    const name = NAMES[new URL(issuer).hostname] ?? (input.name?.trim() || 'votre compte');
    const { rows } = await this.db.query<{ past: boolean | null }>(
      'SELECT $1::date <= (now() AT TIME ZONE $2)::date AS past',
      [expiresOn, timezone()],
    );
    if (rows[0].past) throw new BadRequestException("La date d'expiration est déjà passée.");

    const kept = input.secret ? null : await this.savedSecret(issuer, clientId);
    const secret = input.secret || kept!.secret;
    const config = await discover(issuer, clientId, secret).catch((e: Error) => {
      throw new BadRequestException(
        `Ce fournisseur est injoignable, ou son adresse est fausse : ${reason(e)}`,
      );
    });
    await checkSecret(config);

    // Ni le compte ni le secret ne changent : il n'y a rien à essayer de nouveau.
    if (kept?.state === 'live') {
      await this.db.query("UPDATE sso SET name = $1, expires_on = $2 WHERE state = 'live'", [
        name,
        expiresOn,
      ]);
      await this.discard();
      return true;
    }
    await this.db.query(
      `INSERT INTO sso (state, issuer, client_id, secret, name, expires_on, saved_by)
       VALUES ('draft', $1, $2, $3, $4, $5, $6)
       ON CONFLICT (state) DO UPDATE SET
         issuer = EXCLUDED.issuer, client_id = EXCLUDED.client_id, secret = EXCLUDED.secret,
         name = EXCLUDED.name, expires_on = EXCLUDED.expires_on, saved_by = EXCLUDED.saved_by,
         saved_at = now()`,
      [issuer, clientId, this.box.seal(secret, OWNER), name, expiresOn, savedBy],
    );
    return false;
  }

  /** Le secret déjà déposé pour ce compte, d'abord celui qui attend son essai. */
  private async savedSecret(issuer: string, clientId: string) {
    for (const state of ['draft', 'live'] as const) {
      const saved = await this.provider(state);
      if (saved?.issuer === issuer && saved.clientId === clientId) {
        try {
          return { state, secret: this.open(saved) };
        } catch {
          break; // ENCRYPTION_KEY a changé
        }
      }
    }
    throw new BadRequestException('Collez le secret client.');
  }

  /** Oublie les réglages qui attendent un essai. */
  async discard(): Promise<boolean> {
    const { rowCount } = await this.db.query("DELETE FROM sso WHERE state = 'draft'");
    return Boolean(rowCount);
  }

  /** Impose le compte de l'entreprise, ou accepte de nouveau les mots de passe. */
  async require(required: boolean, me: Session) {
    // Dans une seule requête : ce compte peut être remplacé au même moment.
    const { rowCount } = await this.db.query(
      `UPDATE sso SET required = $1 WHERE state = 'live'
         AND (NOT $1 OR EXISTS (SELECT FROM users WHERE email = $2 AND sso_subject IS NOT NULL))`,
      [required, me.email],
    );
    if (!rowCount) {
      throw new ConflictException(
        "Connectez-vous d'abord vous-même avec ce compte : sinon, vous pourriez ne plus pouvoir entrer.",
      );
    }
  }

  /** Les mots de passe marchent de nouveau. Celui qui retire ce compte doit donc en avoir un. */
  async remove(me: Session): Promise<boolean> {
    if (!me.password && (await this.links()).live) {
      throw new ConflictException(
        "Vous n'avez pas de mot de passe : sans ce compte, vous ne pourriez plus entrer. Demandez à un administrateur qui en a un.",
      );
    }
    const { rowCount } = await this.db.query('DELETE FROM sso');
    return Boolean(rowCount);
  }

  // --- Essai ---

  /** L'essai porte sur les réglages qui attendent, sinon sur ceux qui servent déjà. */
  private async candidate(): Promise<Provider> {
    const provider = (await this.provider('draft')) ?? (await this.provider('live'));
    if (!provider) throw new ConflictException("Déposez d'abord les réglages du fournisseur.");
    return provider;
  }

  /** Les erreurs d'un essai restent à l'écran : elles ne concernent personne d'autre. */
  private async trial(provider: Provider) {
    try {
      return await discover(provider.issuer, provider.clientId, this.open(provider));
    } catch (e) {
      const message = `Le fournisseur est injoignable ou mal réglé : ${reason(e as Error)}`;
      this.log.warn(message);
      throw new HttpException({ message, code: 'down' satisfies Refusal }, 409);
    }
  }

  async startTrial(redirectUri: string) {
    return depart(await this.trial(await this.candidate()), redirectUri);
  }

  /**
   * L'administrateur revient du fournisseur : la connexion marche, elle s'ouvre donc à tous. mine :
   * il est entré avec son propre compte.
   */
  async finishTrial(callback: string, flow: Flow, me: Session): Promise<{ mine: boolean }> {
    const provider = await this.candidate();
    const claims = await this.exchange(await this.trial(provider), callback, flow, async (e) => {
      this.log.warn(`Essai refusé : ${reason(e)}`);
      return refuse('secret');
    });
    const email = companyEmail(claims);
    if (!email) throw refuse('outside');
    const subject = subjectOf(claims);

    const mine = await transaction(this.db, async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1)', [LOCKS.accounts]);
      const { rows } = await tx.query<Provider & { state: State; required: boolean }>(
        'SELECT state, issuer, client_id AS "clientId", secret AS sealed, required FROM sso FOR UPDATE',
      );
      const tested = rows.find((row) => row.sealed.equals(provider.sealed));
      if (!tested) throw refuse('failed'); // d'autres réglages ont été déposés entre-temps
      const live = rows.find(({ state }) => state === 'live');

      // Un autre fournisseur, ou une autre inscription, donne d'autres identifiants aux mêmes
      // personnes. Chacune sera reconnue à son adresse, comme à sa première connexion.
      if (live?.issuer !== tested.issuer || live.clientId !== tested.clientId) {
        await tx.query('UPDATE users SET sso_subject = NULL WHERE sso_subject IS NOT NULL');
      }
      if (email === me.email) {
        await tx.query(
          `UPDATE users SET sso_subject = $2 WHERE email = $1 AND sso_subject IS NULL
             AND NOT EXISTS (SELECT FROM users WHERE sso_subject = $2)`,
          [me.email, subject],
        );
      }
      const { rowCount } = await tx.query('SELECT FROM users WHERE email = $1 AND sso_subject = $2', [
        me.email,
        subject,
      ]);
      // Sans mot de passe pour rattraper une erreur, il doit être sûr de pouvoir revenir.
      if (live?.required && !rowCount) throw refuse('other');

      if (tested.state === 'draft') await tx.query("DELETE FROM sso WHERE state = 'live'");
      await tx.query("UPDATE sso SET state = 'live', tested_at = now(), required = $2 WHERE state = $1", [
        tested.state,
        live?.required ?? false,
      ]);
      return Boolean(rowCount);
    });
    await this.alerts.fixed(null, ['sso', 'sso-key'], me.email);
    return { mine };
  }

  // --- Connexion ---

  /** L'adresse où envoyer la personne, et ce que son navigateur doit garder d'ici son retour. */
  async start(redirectUri: string): Promise<{ url: string; flow: Flow }> {
    return depart(await this.connect(), redirectUri);
  }

  /** callback : l'adresse complète à laquelle le fournisseur l'a renvoyée. */
  async finish(callback: string, flow: Flow) {
    // Un secret peut expirer. Plus personne n'entre alors avec ce compte.
    const claims = await this.exchange(await this.connect(), callback, flow, (e) =>
      this.broken(`Le fournisseur refuse le secret client, expiré ou remplacé : ${reason(e)}`),
    );
    await this.alerts.fixed(null, ['sso'], null);
    return this.auth.openSession(await this.identify(claims), SESSION_DAYS, 'sso');
  }

  /** Échange ce que rapporte la personne contre son identité. refused : le service est en cause. */
  private async exchange(
    config: oidc.Configuration,
    callback: string,
    { state, nonce, verifier }: Flow,
    refused: (e: Error) => Promise<HttpException>,
  ): Promise<oidc.IDToken> {
    if (!URL.canParse(callback)) throw refuse('failed');
    const tokens = await oidc
      .authorizationCodeGrant(config, new URL(callback), {
        expectedState: state,
        expectedNonce: nonce,
        pkceCodeVerifier: verifier,
        idTokenExpected: true,
      })
      .catch(async (e: Error) => {
        if (refusesClient(e)) throw await refused(e);
        // La personne a renoncé, ou le retour ne correspond pas à son départ.
        this.log.warn(`Connexion refusée : ${reason(e)}`);
        throw refuse(e instanceof oidc.AuthorizationResponseError ? 'canceled' : 'failed');
      });
    return tokens.claims()!;
  }

  /** Personne ne peut plus entrer avec ce compte : les administrateurs doivent le savoir. */
  private async broken(detail: string) {
    this.log.error(detail);
    await this.alerts.found({
      app: null,
      key: 'sso',
      level: 'error',
      title: "La connexion avec le compte de l'entreprise ne marche plus",
      detail: `${detail}. Corrigez-la dans le dashboard, « Administration », « Connexion ».`,
    });
    return refuse('down');
  }

  /**
   * L'accès de cette personne. Il faut avoir été invité, ou être dans un groupe qui donne un rôle.
   * L'adresse email ne sert qu'à la première connexion : elle est ensuite reconnue à son identifiant.
   */
  private async identify(claims: oidc.IDToken): Promise<string> {
    const groups = readGroups(claims);
    if (!groups) await this.tooManyGroups();
    const { email, created, gone } = await transaction(this.db, async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1)', [LOCKS.accounts]);
      const person = await this.find(tx, claims, groups);
      return { ...person, gone: groups !== null && (await this.syncRoles(tx, person.email, groups)) };
    });
    // Elle n'était venue que par un groupe, qu'elle a quitté : son accès est déjà effacé.
    if (gone) throw refuse('unknown');
    if (created) await this.history.record(email, 'user.group', { target: email });
    return email;
  }

  private async find(tx: PoolClient, claims: oidc.IDToken, groups: string[] | null) {
    const subject = subjectOf(claims);
    const { rows: known } = await tx.query<{ email: string }>(
      'SELECT email FROM users WHERE sso_subject = $1',
      [subject],
    );
    if (known[0]) return { email: known[0].email, created: false };

    const email = companyEmail(claims);
    if (!email) throw refuse('outside');
    const { rows } = await tx.query<{ mine: boolean }>(
      `WITH linked AS (
         UPDATE users SET sso_subject = $2 WHERE email = $1 AND sso_subject IS NULL RETURNING email
       ), used AS (DELETE FROM invitations WHERE email IN (SELECT email FROM linked))
       SELECT EXISTS (SELECT FROM linked) AS mine FROM users WHERE email = $1`,
      [email, subject],
    );
    // L'adresse a changé de main : la nouvelle personne ne doit pas hériter de l'accès.
    if (rows[0] && !rows[0].mine) throw refuse('taken');
    if (rows[0]) return { email, created: false };

    const { rowCount } = await tx.query(
      `INSERT INTO users (email, sso_subject, by_group)
       SELECT $1, $2, true WHERE EXISTS (SELECT FROM sso_groups WHERE group_id = ANY($3))`,
      [email, subject, groups ?? []],
    );
    if (!rowCount) throw refuse('unknown');
    return { email, created: true };
  }

  /**
   * Donne les rôles de ses groupes, et retire ceux des groupes quittés. Renvoie vrai si elle n'a
   * plus aucun accès.
   */
  private async syncRoles(tx: PoolClient, email: string, groups: string[]): Promise<boolean> {
    const wanted = 'SELECT role_id FROM sso_groups WHERE group_id = ANY($2)';
    await tx.query(
      `DELETE FROM user_roles WHERE email = $1 AND by_group AND role_id NOT IN (${wanted})`,
      [email, groups],
    );
    await tx.query(
      `INSERT INTO user_roles (email, role_id, by_group) SELECT DISTINCT $1, role_id, true
       FROM sso_groups WHERE group_id = ANY($2) ON CONFLICT DO NOTHING`,
      [email, groups],
    );
    const { rowCount } = await tx.query(
      `DELETE FROM users WHERE email = $1 AND by_group AND password_hash IS NULL
         AND NOT EXISTS (SELECT FROM user_roles WHERE email = $1)`,
      [email],
    );
    return Boolean(rowCount);
  }

  /** Microsoft n'envoie plus la liste au-delà de 200 groupes. Les rôles restent alors tels quels. */
  private async tooManyGroups() {
    const { rowCount } = await this.db.query('SELECT FROM sso_groups LIMIT 1');
    if (!rowCount) return;
    await this.alerts.found({
      app: null,
      key: 'sso-groups',
      level: 'warn',
      title: "Les groupes d'une personne ne sont pas lus",
      detail:
        "Elle en a trop pour que Microsoft les envoie, donc ses rôles n'ont pas changé. Dans Entra, choisissez « Groupes affectés à l'application » dans la configuration du jeton.",
    });
  }

  /** Les groupes qui donnent un rôle. */
  async groups(): Promise<SsoGroup[]> {
    const { rows } = await this.db.query<SsoGroup>(
      'SELECT group_id AS "group", name, role_id AS role FROM sso_groups ORDER BY lower(name), group_id',
    );
    return rows;
  }

  async saveGroups(groups: SsoGroup[]) {
    const unique = new Set(groups.map(({ group, role }) => `${group} ${role}`));
    if (unique.size < groups.length) {
      throw new BadRequestException('Le même groupe donne deux fois le même rôle.');
    }
    await transaction(this.db, async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1)', [LOCKS.accounts]);
      await tx.query('DELETE FROM sso_groups');
      const { rowCount } = await tx.query(
        `INSERT INTO sso_groups (group_id, role_id, name)
         SELECT g."group", r.id, g.name FROM json_to_recordset($1) AS g ("group" text, name text, role uuid)
         JOIN roles r ON r.id = g.role`,
        [JSON.stringify(groups)],
      );
      if (rowCount !== groups.length) throw new BadRequestException("Un de ces rôles n'existe plus.");
    });
  }

  /** Relu à chaque connexion : un nouveau secret sert aussitôt, sur tous les serveurs. */
  private async provider(state: State): Promise<Provider | null> {
    const { rows } = await this.db.query<Provider>(
      'SELECT issuer, client_id AS "clientId", secret AS sealed FROM sso WHERE state = $1',
      [state],
    );
    return rows[0] ?? null;
  }

  private open({ sealed }: Provider): string {
    try {
      return this.box!.open(sealed, OWNER);
    } catch {
      throw new Error('le secret est illisible, car ENCRYPTION_KEY a changé');
    }
  }

  /** Ce que le fournisseur publie sur lui-même se lit une fois, tant que rien ne change. */
  private async connect(): Promise<oidc.Configuration> {
    const provider = await this.provider('live');
    if (!provider) throw new HttpException('La connexion avec ce compte est désactivée', 404);
    const key = provider.sealed.toString('base64');
    if (this.held?.key !== key) {
      const read = async () => discover(provider.issuer, provider.clientId, this.open(provider));
      this.held = { key, config: read() };
    }
    const { held } = this;
    return held.config.catch(async (e: Error) => {
      if (this.held === held) this.held = undefined; // la prochaine personne réessaie
      throw await this.broken(`Le fournisseur est injoignable ou mal réglé : ${reason(e)}`);
    });
  }
}

function discover(issuer: string, clientId: string, secret: string) {
  const url = new URL(issuer);
  return oidc.discovery(url, clientId, secret, undefined, {
    timeout: TIMEOUT,
    // La signature du jeton est vérifiée, même reçu directement du fournisseur.
    execute: [
      oidc.enableNonRepudiationChecks,
      ...(LOCAL.includes(url.hostname) ? [oidc.allowInsecureRequests] : []),
    ],
  });
}

async function depart(config: oidc.Configuration, redirectUri: string) {
  const flow: Flow = {
    state: oidc.randomState(),
    nonce: oidc.randomNonce(),
    verifier: oidc.randomPKCECodeVerifier(),
  };
  const url = oidc.buildAuthorizationUrl(config, {
    redirect_uri: redirectUri,
    scope: 'openid email profile',
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: await oidc.calculatePKCECodeChallenge(flow.verifier),
    code_challenge_method: 'S256',
  });
  return { url: url.href, flow };
}

/**
 * Présente un code inventé. La plupart des fournisseurs regardent d'abord le secret : un secret mal
 * copié se voit donc tout de suite. Sinon, l'essai le dira.
 */
async function checkSecret(config: oidc.Configuration) {
  await oidc
    .genericGrantRequest(config, 'authorization_code', {
      code: 'verification',
      redirect_uri: 'https://localhost/',
      code_verifier: oidc.randomPKCECodeVerifier(),
    })
    .catch((e: Error) => {
      if (!refusesClient(e)) return;
      throw new BadRequestException(
        `Le fournisseur refuse cet identifiant ou ce secret. Copiez la valeur du secret, et non son identifiant. Sa réponse : ${reason(e)}`,
      );
    });
}

/** L'adresse du fournisseur, si seules des personnes de l'entreprise peuvent en venir. */
export function readIssuer(input: string): string {
  const issuer = input.trim().replace(/\/\.well-known\/openid-configuration$/, '');
  const url = URL.canParse(issuer) ? new URL(issuer) : null;
  const secure = url?.protocol === 'https:' || (url && LOCAL.includes(url.hostname));
  if (!url || !secure || url.search || url.hash || url.username) {
    throw new BadRequestException("L'adresse du fournisseur commence par https://.");
  }
  if (url.hostname === MICROSOFT) {
    // common, organizations : toute organisation du monde entrerait, avec l'adresse de son choix.
    const [, tenant] = url.pathname.match(/^\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/v2\.0$/i) ?? [];
    if (!tenant || tenant.toLowerCase() === PERSONAL) {
      throw new BadRequestException(
        "Donnez l'ID de l'annuaire de votre entreprise : une suite de 36 caractères, avec des tirets.",
      );
    }
  }
  return issuer;
}

/**
 * Les groupes de la personne, et les rôles que l'application lui donne chez le fournisseur. null
 * s'il dit qu'il y en a trop pour les envoyer : les croire vides retirerait des accès.
 */
export function readGroups(claims: oidc.IDToken): string[] | null {
  const { groups, roles, _claim_names, hasgroups } = claims as Record<string, unknown>;
  if (hasgroups || (_claim_names && typeof _claim_names === 'object' && 'groups' in _claim_names)) {
    return null;
  }
  return [groups, roles].flat().filter((name): name is string => typeof name === 'string');
}

const subjectOf = ({ iss, sub }: oidc.IDToken) => `${iss} ${sub}`;

/** En JSON : une partie peut venir de l'adresse de retour, donc de n'importe qui. */
function reason(e: Error & { error?: string; error_description?: string }) {
  const { error, error_description, cause, message } = e;
  const details = [error, error_description, cause instanceof Error && cause.message];
  return JSON.stringify([message, ...details].filter(Boolean).join(', ').slice(0, 400));
}

const refusesClient = (e: Error) =>
  e instanceof oidc.WWWAuthenticateChallengeError ||
  (e instanceof oidc.ResponseBodyError && ['invalid_client', 'unauthorized_client'].includes(e.error));

/**
 * L'adresse de la personne, si le fournisseur en répond. Google laisse créer un compte avec
 * n'importe quelle adresse : seul un compte d'entreprise a un domaine (hd). Chez Microsoft, un
 * invité vient d'un autre annuaire (idp), qui peut lui donner l'adresse qu'il veut.
 */
export function companyEmail(claims: oidc.IDToken): string | null {
  const { iss, email, email_verified, preferred_username, hd, idp } = claims;
  const address = String(email ?? preferred_username ?? '').toLowerCase();
  if (email_verified === false || (idp && idp !== iss)) return null;
  if (iss === GOOGLE && !(email_verified && hd)) return null;
  return isEmail(address) ? address : null;
}
