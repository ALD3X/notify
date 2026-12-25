import { BadRequestException } from '@nestjs/common';
import { isEmail } from 'class-validator';
import * as oidc from 'openid-client';
import { GOOGLE, LOCAL, MICROSOFT, PERSONAL } from './sso.js';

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

export const subjectOf = ({ iss, sub }: oidc.IDToken) => `${iss} ${sub}`;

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
