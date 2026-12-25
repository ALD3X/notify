import { HttpException, Injectable, Logger } from '@nestjs/common';
import { isEmail } from 'class-validator';
import * as oidc from 'openid-client';
import { Pool } from 'pg';
import { AlertsService } from '../alerts/alerts.service.js';
import { AuthService } from './auth.service.js';

/** Ce que le navigateur garde pendant qu'il est chez le fournisseur. */
export interface Flow {
  state: string;
  nonce: string;
  verifier: string;
}

/**
 * La page de connexion a une phrase pour chacun. outside : le compte n'est pas de l'entreprise.
 * unknown : la personne n'a pas été invitée. taken : son adresse appartenait à une autre.
 */
type Refusal = 'canceled' | 'failed' | 'outside' | 'unknown' | 'taken' | 'down';

const GOOGLE = 'https://accounts.google.com';
const TIMEOUT = 10; // secondes
/** Se reconnecter ne coûte qu'un clic, et une personne partie perd son accès en un jour. */
const SESSION_DAYS = 1;

const refuse = (code: Refusal) => new HttpException({ message: code, code }, code === 'down' ? 503 : 403);

const provider = () => {
  const { OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, OIDC_NAME } = process.env;
  if (!OIDC_ISSUER || !OIDC_CLIENT_ID) return null;
  const { hostname } = new URL(OIDC_ISSUER);
  const known = { 'login.microsoftonline.com': 'Microsoft', 'accounts.google.com': 'Google' };
  return {
    issuer: OIDC_ISSUER,
    clientId: OIDC_CLIENT_ID,
    secret: OIDC_CLIENT_SECRET,
    name: OIDC_NAME || known[hostname as keyof typeof known] || 'votre compte',
    // En local seulement, pour les tests
    insecure: ['localhost', '127.0.0.1'].includes(hostname),
  };
};

/** La connexion avec le compte de l'entreprise (OpenID Connect). */
@Injectable()
export class SsoService {
  private readonly log = new Logger('sso');
  private config?: Promise<oidc.Configuration>;

  constructor(
    private readonly db: Pool,
    private readonly auth: AuthService,
    private readonly alerts: AlertsService,
  ) {
    const settings = provider(); // une adresse mal écrite se voit au démarrage
    if (!settings && !auth.passwords) {
      throw new Error('OIDC_ONLY=true demande aussi OIDC_ISSUER et OIDC_CLIENT_ID');
    }
    // Toute organisation du monde pourrait s'y connecter, avec l'adresse de son choix.
    if (/\/(common|organizations|consumers)\b/.test(settings?.issuer ?? '')) {
      throw new Error(
        "OIDC_ISSUER doit désigner l'annuaire de votre entreprise : https://login.microsoftonline.com/<identifiant de l'annuaire>/v2.0",
      );
    }
  }

  /** Ce que propose la page de connexion. sso : le nom du fournisseur. */
  options(): { sso: string | null; passwords: boolean } {
    return { sso: provider()?.name ?? null, passwords: this.auth.passwords };
  }

  /** L'adresse où envoyer la personne, et ce que son navigateur doit garder d'ici son retour. */
  async start(redirectUri: string): Promise<{ url: string; flow: Flow }> {
    const config = await this.connect();
    const flow = {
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

  /** callback : l'adresse complète à laquelle le fournisseur l'a renvoyée. */
  async finish(callback: string, { state, nonce, verifier }: Flow) {
    const config = await this.connect();
    if (!URL.canParse(callback)) throw refuse('failed');
    const tokens = await oidc
      .authorizationCodeGrant(config, new URL(callback), {
        expectedState: state,
        expectedNonce: nonce,
        pkceCodeVerifier: verifier,
        idTokenExpected: true,
      })
      .catch(async (e: Error) => {
        // Chez Microsoft, cette clé expire. Plus personne n'entre alors avec ce compte.
        if (refusesClient(e)) {
          throw await this.broken(
            `Le fournisseur refuse OIDC_CLIENT_SECRET, expiré ou mal copié : ${reason(e)}`,
          );
        }
        // La personne a renoncé, ou le retour ne correspond pas à son départ.
        this.log.warn(`Connexion refusée : ${reason(e)}`);
        throw refuse(e instanceof oidc.AuthorizationResponseError ? 'canceled' : 'failed');
      });
    await this.alerts.fixed(null, ['sso'], null);
    return this.auth.openSession(await this.identify(tokens.claims()!), SESSION_DAYS);
  }

  /** Personne ne peut plus entrer avec ce compte : les administrateurs doivent le savoir. */
  private async broken(detail: string) {
    this.log.error(detail);
    await this.alerts.found({
      app: null,
      key: 'sso',
      level: 'error',
      title: "La connexion avec le compte de l'entreprise ne marche plus",
      detail,
    });
    return refuse('down');
  }

  /**
   * L'accès de cette personne. Il faut avoir été invité. L'adresse email ne sert qu'à la
   * première connexion : elle est ensuite reconnue à son identifiant.
   */
  private async identify(claims: oidc.IDToken): Promise<string> {
    const subject = `${claims.iss} ${claims.sub}`;
    const { rows: known } = await this.db.query<{ email: string }>(
      'SELECT email FROM users WHERE sso_subject = $1',
      [subject],
    );
    if (known[0]) return known[0].email;

    const email = companyEmail(claims);
    if (!email) throw refuse('outside');
    const { rows } = await this.db.query<{ mine: boolean }>(
      `WITH linked AS (
         UPDATE users SET sso_subject = $2 WHERE email = $1 AND sso_subject IS NULL RETURNING email
       ), used AS (DELETE FROM invitations WHERE email IN (SELECT email FROM linked))
       SELECT EXISTS (SELECT FROM linked) AS mine FROM users WHERE email = $1`,
      [email, subject],
    );
    if (!rows[0]) throw refuse('unknown');
    // L'adresse a changé de main : la nouvelle personne ne doit pas hériter de l'accès.
    if (!rows[0].mine) throw refuse('taken');
    return email;
  }

  /** Les réglages du fournisseur, qu'il publie lui-même. Lus une fois. */
  private connect() {
    const settings = provider();
    if (!settings) throw new HttpException('La connexion avec ce compte est désactivée', 404);
    this.config ??= oidc
      .discovery(new URL(settings.issuer), settings.clientId, settings.secret, undefined, {
        timeout: TIMEOUT,
        // La signature du jeton est vérifiée, même reçu directement du fournisseur.
        execute: [
          oidc.enableNonRepudiationChecks,
          ...(settings.insecure ? [oidc.allowInsecureRequests] : []),
        ],
      })
      .catch(async (e: Error) => {
        this.config = undefined; // la prochaine personne réessaie
        throw await this.broken(`OIDC_ISSUER est injoignable ou mal réglé : ${reason(e)}`);
      });
    return this.config;
  }
}

/** En JSON : une partie peut venir de l'adresse de retour, donc de n'importe qui. */
function reason(e: Error & { error?: string; error_description?: string }) {
  const { error, error_description, cause, message } = e;
  const details = [error, error_description, cause instanceof Error && cause.message];
  return JSON.stringify([message, ...details].filter(Boolean).join(', '));
}

const refusesClient = (e: Error) =>
  e instanceof oidc.WWWAuthenticateChallengeError ||
  (e instanceof oidc.ResponseBodyError && e.error === 'invalid_client');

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
