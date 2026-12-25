import { BadRequestException } from '@nestjs/common';
import { cert } from 'firebase-admin/app';
import { explain, NO_ANSWER, orTimeout } from '../fcm-errors.js';
import type { ServiceAccount } from '../service-account.js';

const API = 'https://firebase.googleapis.com/v1beta1';

export interface Operation {
  name: string;
  done?: boolean;
  response?: { appId: string };
  error?: { message: string };
}

export const refused = (message: string) =>
  new BadRequestException(`Google refuse cet enregistrement : ${message}`);

/** Les appels à l'API de Google qui gère les projets Firebase, au nom d'un compte de service. */
export class GoogleClient {
  // Avant que la requête du dashboard n'expire. Relancer reprend là où on en était.
  private readonly deadline = AbortSignal.timeout(45_000);
  private token?: string;

  constructor(private readonly account: ServiceAccount) {}

  async request<T>(path: string, body?: object): Promise<T> {
    this.token ??= await this.signIn();
    const res = await fetch(`${API}/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: body && JSON.stringify(body),
      signal: this.deadline,
    }).catch(() => null);
    if (res?.ok) return res.json() as Promise<T>;
    if (!res || res.status === 429 || res.status >= 500) {
      throw new BadRequestException(NO_ANSWER);
    }

    const answer = (await res.json().catch(() => null)) as Operation | null;
    const message = answer?.error?.message ?? `erreur ${res.status}`;
    if (/has not been used in project|is disabled/.test(message)) {
      throw new BadRequestException({
        message:
          "L'API Firebase Management est désactivée dans ce projet. Activez-la, attendez une minute, puis réessayez.",
        link: `https://console.cloud.google.com/apis/library/firebase.googleapis.com?project=${this.account.projectId}`,
      });
    }
    if (res.status === 403) {
      throw new BadRequestException(
        "Cette clé n'a pas le droit d'enregistrer des apps dans Firebase. Déposez celle que la console donne dans Paramètres, Comptes de service.",
      );
    }
    throw refused(message);
  }

  private async signIn() {
    try {
      const { access_token } = await orTimeout(cert(this.account).getAccessToken());
      return access_token;
    } catch (e) {
      throw explain(e, 'cette clé');
    }
  }
}
