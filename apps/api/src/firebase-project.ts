import { setTimeout as sleep } from 'node:timers/promises';
import { BadRequestException } from '@nestjs/common';
import { cert } from 'firebase-admin/app';
import { explain, NO_ANSWER, orTimeout } from './fcm-errors.js';
import type { ServiceAccount } from './service-account.js';

const API = 'https://firebase.googleapis.com/v1beta1';

const RESOURCES = { web: 'webApps', android: 'androidApps', ios: 'iosApps' };
export type Platform = keyof typeof RESOURCES;

interface AppInfo {
  appId: string;
  platform: 'WEB' | 'ANDROID' | 'IOS';
  displayName?: string;
  /** Le package Android ou le bundle ID. */
  namespace?: string;
}

interface AppPage {
  apps?: AppInfo[];
  nextPageToken?: string;
}

interface Operation {
  name: string;
  done?: boolean;
  response?: { appId: string };
  error?: { message: string };
}

const refused = (message: string) =>
  new BadRequestException(`Google refuse cet enregistrement : ${message}`);

/**
 * Les apps d'un projet Firebase, à travers l'API de Google qui les gère. Une instance
 * sert à un enregistrement, puis se jette.
 */
export class FirebaseProject {
  // Avant que la requête du dashboard n'expire. Relancer reprend là où on en était.
  private readonly deadline = AbortSignal.timeout(45_000);
  private token?: string;
  private apps?: AppInfo[];

  constructor(private readonly account: ServiceAccount) {}

  /**
   * Reprend l'app si elle existe déjà dans le projet, sinon l'ajoute. Renvoie le contenu
   * du fichier à mettre dans l'app, ou les réglages du SDK web.
   */
  async register(platform: Platform, name: string, identifier: string): Promise<string> {
    this.apps ??= await this.list();
    // Une app web n'a que son nom pour la reconnaître.
    const found = this.apps.find(
      (app) =>
        app.platform === platform.toUpperCase() &&
        (platform === 'web' ? app.displayName : app.namespace) === identifier,
    );
    const appId = found?.appId ?? (await this.add(platform, name, identifier));
    const config = await this.request<Record<string, string>>(
      `projects/-/${RESOURCES[platform]}/${appId}/config`,
    );
    if (platform !== 'web') {
      return Buffer.from(config.configFileContents, 'base64').toString('utf8');
    }
    const { apiKey, projectId, messagingSenderId } = config;
    return JSON.stringify({ apiKey, projectId, messagingSenderId, appId });
  }

  private async list(): Promise<AppInfo[]> {
    const apps: AppInfo[] = [];
    let pageToken = '';
    do {
      const page = await this.request<AppPage>(
        `projects/${this.account.projectId}:searchApps?pageSize=100&pageToken=${pageToken}`,
      );
      apps.push(...(page.apps ?? []));
      pageToken = page.nextPageToken ?? '';
    } while (pageToken);
    return apps;
  }

  private async add(platform: Platform, name: string, identifier: string) {
    let operation = await this.request<Operation>(
      `projects/${this.account.projectId}/${RESOURCES[platform]}`,
      {
        displayName: name,
        ...(platform === 'android' && { packageName: identifier }),
        ...(platform === 'ios' && { bundleId: identifier }),
      },
    );
    while (!operation.done) {
      await sleep(1_000);
      operation = await this.request<Operation>(operation.name);
    }
    if (operation.error) throw refused(operation.error.message);
    return operation.response!.appId;
  }

  private async request<T>(path: string, body?: object): Promise<T> {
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
