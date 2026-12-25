import { ConflictException, HttpException, Injectable, Logger } from '@nestjs/common';
import * as oidc from 'openid-client';
import { AlertsService } from '../../alerts/alerts.service.js';
import { SsoLinks } from './links.service.js';
import { discover, reason, refusesClient } from './oidc.js';
import { type Flow, type Provider, refuse } from './sso.js';

/** Le dialogue avec le fournisseur, pour une connexion ou un essai. */
@Injectable()
export class SsoClient {
  private readonly log = new Logger('sso');
  private held?: { key: string; config: Promise<oidc.Configuration> };

  constructor(
    private readonly alerts: AlertsService,
    private readonly links: SsoLinks,
  ) {}

  // --- Essai ---

  /** L'essai porte sur les réglages qui attendent, sinon sur ceux qui servent déjà. */
  async candidate(): Promise<Provider> {
    const provider = (await this.links.provider('draft')) ?? (await this.links.provider('live'));
    if (!provider) throw new ConflictException("Déposez d'abord les réglages du fournisseur.");
    return provider;
  }

  /** Échange ce que rapporte la personne contre son identité. refused : le service est en cause. */
  async exchange(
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
  async broken(detail: string) {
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

  /** Ce que le fournisseur publie sur lui-même se lit une fois, tant que rien ne change. */
  async connect(): Promise<oidc.Configuration> {
    const provider = await this.links.provider('live');
    if (!provider) throw new HttpException('La connexion avec ce compte est désactivée', 404);
    const key = provider.sealed.toString('base64');
    if (this.held?.key !== key) {
      const read = async () => discover(provider.issuer, provider.clientId, this.links.open(provider));
      this.held = { key, config: read() };
    }
    const { held } = this;
    return held.config.catch(async (e: Error) => {
      if (this.held === held) this.held = undefined; // la prochaine personne réessaie
      throw await this.broken(`Le fournisseur est injoignable ou mal réglé : ${reason(e)}`);
    });
  }
}
