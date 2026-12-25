import { setTimeout as sleep } from 'node:timers/promises';
import { GoogleClient, type Operation, refused } from './firebase/google-client.js';
import type { ServiceAccount } from './service-account.js';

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

/**
 * Les apps d'un projet Firebase, à travers l'API de Google qui les gère. Une instance
 * sert à un enregistrement, puis se jette.
 */
export class FirebaseProject {
  private readonly google: GoogleClient;
  private apps?: AppInfo[];

  constructor(private readonly account: ServiceAccount) {
    this.google = new GoogleClient(account);
  }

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
    const config = await this.google.request<Record<string, string>>(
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
      const page = await this.google.request<AppPage>(
        `projects/${this.account.projectId}:searchApps?pageSize=100&pageToken=${pageToken}`,
      );
      apps.push(...(page.apps ?? []));
      pageToken = page.nextPageToken ?? '';
    } while (pageToken);
    return apps;
  }

  private async add(platform: Platform, name: string, identifier: string) {
    let operation = await this.google.request<Operation>(
      `projects/${this.account.projectId}/${RESOURCES[platform]}`,
      {
        displayName: name,
        ...(platform === 'android' && { packageName: identifier }),
        ...(platform === 'ios' && { bundleId: identifier }),
      },
    );
    while (!operation.done) {
      await sleep(1_000);
      operation = await this.google.request<Operation>(operation.name);
    }
    if (operation.error) throw refused(operation.error.message);
    return operation.response!.appId;
  }
}
