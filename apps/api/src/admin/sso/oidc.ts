import { BadRequestException } from '@nestjs/common';
import * as oidc from 'openid-client';
import { type Flow, LOCAL, TIMEOUT } from './sso.js';

export function discover(issuer: string, clientId: string, secret: string) {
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

export async function depart(config: oidc.Configuration, redirectUri: string) {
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
export async function checkSecret(config: oidc.Configuration) {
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

/** En JSON : une partie peut venir de l'adresse de retour, donc de n'importe qui. */
export function reason(e: Error & { error?: string; error_description?: string }) {
  const { error, error_description, cause, message } = e;
  const details = [error, error_description, cause instanceof Error && cause.message];
  return JSON.stringify([message, ...details].filter(Boolean).join(', ').slice(0, 400));
}

export const refusesClient = (e: Error) =>
  e instanceof oidc.WWWAuthenticateChallengeError ||
  (e instanceof oidc.ResponseBodyError && ['invalid_client', 'unauthorized_client'].includes(e.error));
