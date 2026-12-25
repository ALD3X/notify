# Stack technique

Tout ce que le projet utilise. Les versions données ici sont celles installées le
25 décembre 2026. En cas de doute, `pnpm-lock.yaml` fait foi, et `.nvmrc` pour Node. La version
de l'app est dans `.version`.

Le parcours d'une notification est dessiné dans [principe.svg](principe.svg).

## En bref

| Partie | Dossier | Stack |
|---|---|---|
| API et envois | `apps/api` | NestJS, PostgreSQL, Redis, BullMQ |
| Dashboard | `apps/web` | Next.js, React |
| Boutique de démo | `apps/demo-app` | Node seul, sans dépendance |
| Emails et push | | SendGrid, Microsoft 365, Firebase Cloud Messaging |
| Déploiement | `helm`, `.github` | Docker, Kubernetes, Helm, GitHub Actions |

## Commun à tout le dépôt

| Techno | Version | Rôle |
|---|---|---|
| Node.js | 24 | Exécute l'API, le dashboard et la démo |
| TypeScript | 7.1 pour l'API, 5.9 pour le dashboard | Langage |
| pnpm | 10.34 | Installe les dépendances, un seul lockfile pour toutes les apps |
| Turborepo | 2.11 | Lance builds et tests dans le bon ordre, et garde les résultats en cache |

## API : `apps/api`

| Techno | Version | Rôle |
|---|---|---|
| NestJS, sur Express | 12.7 | Routes, injection de dépendances, workers |
| PostgreSQL | 17 | Apps, clés, messages, appareils, envois, personnes, rôles et alertes |
| pg | 8.23 | Requêtes SQL écrites à la main, sans ORM. Les migrations sont des fichiers `.sql` |
| Redis | 7 | Stocke les files d'attente |
| BullMQ | 6.9 | Files `email`, `push` et `inbox`, nouveaux essais espacés, tour de passage entre les apps |
| firebase-admin | 14.7 | Envoie les push des apps |
| nodemailer | 11.1 | Envoie les emails par le serveur de secours, et écrit ceux de Microsoft 365 |
| html-to-text | 10.0 | Écrit la version texte des emails |
| web-push | 4.0 | Chiffre et signe les push d'alerte, envoyés aux navigateurs sans passer par Firebase |
| prom-client | 15.1 | Mesures pour Prometheus |
| openid-client | 6.9 | Connexion avec le compte de l'entreprise |
| class-validator, class-transformer | 0.15, 0.5 | Vérifient les données reçues |
| `node:crypto` | celle de Node | AES-256-GCM pour ce qui est déposé dans le dashboard, HMAC pour les codes de la double authentification, scrypt pour les mots de passe, SHA-256 pour les clés d'API et les sessions |

SendGrid, Microsoft Graph et l'API de gestion de Firebase sont appelés directement par `fetch`, sans
SDK.

## Dashboard : `apps/web`

| Techno | Version | Rôle |
|---|---|---|
| Next.js | 16.5 | App Router, Server Components et Server Actions, build Turbopack |
| React | 19.3 | Interface |
| lucide-react | 1.96 | Icônes |
| uqr | 0.1 | Dessine le QR code de la double authentification |
| firebase | 13.5 | Inscrit le navigateur aux push, pour l'essai de l'assistant |
| Inter, par Fontsource | 5.3 | Police des textes. Les titres sont en Borna, sous licence, à ajouter à la main |

Le style est en CSS simple, dans `app/styles/`, et les graphiques sont des composants
maison : ni Tailwind, ni bibliothèque de composants ou de graphiques. Le navigateur ne parle
jamais à l'API : tous les appels partent du serveur Next.

## Boutique de démo : `apps/demo-app`

Un serveur `node:http` en TypeScript, que Node lance sans compilation, et une page HTML. Elle
utilise `client/notify.ts`, comme une vraie app. Pour recevoir de vrais push, la page charge le
SDK web de Firebase (13.5) depuis le CDN de Google.

## Tests

| Techno | Version | Rôle |
|---|---|---|
| `node:test` | celle de Node | Tests unitaires et d'intégration de l'API |
| Vitest | 5.1 | Tests du dashboard, et de la cloche à copier dans les apps |
| Testing Library, jsdom | 16.3, 31.3 | Affichent et manipulent les composants dans un navigateur simulé |
| Playwright | 1.66 | Joue les parcours du dashboard dans Chromium |
| axe-core | 4.14 | Vérifie l'accessibilité de chaque page |

Les tests d'intégration et ceux du navigateur utilisent de vrais Postgres et Redis. Seuls SendGrid,
Microsoft 365, Firebase et le fournisseur d'identité sont simulés.

## Déploiement

| Techno | Version | Rôle |
|---|---|---|
| Docker | images Node sur Alpine | Une image pour l'API, une pour le dashboard |
| Docker Compose | 2 | Tout le service en local, avec Postgres et Redis |
| Kubernetes, Helm | Helm 4.3 | Déploie l'accp et la prod avec le même chart |
| cert-manager, Let's Encrypt | celle du cluster | Certificats HTTPS |
| GitHub Actions | | Tests, images, déploiement |
| GitHub Container Registry | | Stocke les images |
| Prometheus, Grafana | ceux de l'entreprise | Facultatifs : lisent les mesures de l'API. Tableau dans `docs/grafana.json` |

## Services externes

| Service | Rôle |
|---|---|
| SendGrid | Envoie les emails, puis signale par webhook ceux qui sont livrés, ouverts ou rejetés |
| Firebase Cloud Messaging | Envoie les push Android et navigateur, et ceux des iPhone par l'APNs d'Apple |
| Services de push des navigateurs | Ceux de Google, Mozilla, Apple et Microsoft livrent les push d'alerte du dashboard |
| Teams, Slack ou un webhook | Facultatifs : reçoivent les alertes |
| Microsoft 365, par l'API Graph | Facultatif : envoie les emails qui partent d'une boîte de l'entreprise |
| Un serveur SMTP | Facultatif : envoie les emails quand SendGrid ne marche plus |
| Microsoft Entra, Google ou un autre fournisseur OpenID Connect | Facultatif : connecte au dashboard avec le compte de l'entreprise |

## Changer une version

| Quoi | Où |
|---|---|
| L'app | `.version`, puis `pnpm sync-versions` |
| Node | `.nvmrc`, puis `pnpm sync-versions` et `pnpm install` |
| pnpm | `packageManager` du `package.json` racine |
| Postgres, Redis | `docker-compose.yml`, `.github/workflows/ci-cd.yml`, et les serveurs de l'accp et de la prod |
| Le reste | `package.json` de l'app, puis `pnpm install` |
