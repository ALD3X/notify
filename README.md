# notify

Un seul service pour les emails et les push de toutes tes apps, avec un dashboard pour
suivre les envois en temps réel, donner les accès et écrire les messages.

![Les apps signalent un événement, le service envoie les emails par SendGrid et les push par Firebase, et le dashboard suit le tout](docs/principe.svg)

| Dossier | Contenu |
|---|---|
| `apps/api/` | Service Nest : API, files BullMQ, envois, migrations |
| `apps/web/` | Dashboard Next : KPI, journal des envois, accès des apps, messages |
| `apps/demo-app/` | Fausse boutique avec des boutons, pour essayer |
| `client/notify.ts` | Fonction à copier dans tes apps |
| `docs/` | Le schéma ci-dessus et la [stack technique](docs/stack.md) |
| `env/` | Secrets de l'accp et de la prod, hors de Git |
| `helm/` | Chart Kubernetes, envoi des secrets et accès limité pour la CI |
| `.github/workflows/` | Tests, images Docker, déploiement |
| `.version`, `.nvmrc` | Versions de l'app et de Node, pour tout le dépôt |
| `scripts/` | Recopie ces deux versions là où il le faut |

## Essayer en local

```bash
docker compose up --build -d --wait
docker compose exec api node dist/cli.js demo                    # données de test
docker compose exec api node dist/cli.js add-user moi@exemple.fr # affiche le mot de passe
```

- Dashboard : http://localhost:3101
- Boutique de démo : http://localhost:3102. Chaque bouton simule un appel (commande payée,
  colis expédié, doublon, mauvaise clé...) et montre la réponse du service. Le résultat
  apparaît dans le dashboard, app `boutique`.

Rien ne part vraiment tant que `DRY_RUN` vaut `true` : les envois s'affichent dans
`docker compose logs api`. Pour recevoir de vrais emails, copie `.env.example` en `.env`,
mets `DRY_RUN=false` et ta clé SendGrid, puis relance `docker compose up -d`. Donne aussi à
`boutique` une adresse d'expéditeur de ton domaine, dans « Accès et réglages ».

Pour repartir de zéro : `docker compose down -v`.

## Développer

Le dépôt est un monorepo Turborepo. Il faut pnpm et la version de Node écrite dans `.nvmrc`.

```bash
pnpm install
cp .env.example .env        # la première fois seulement, sinon ton .env est écrasé
docker compose up -d postgres redis
pnpm dev                    # API sur le port 3100, dashboard sur http://localhost:3000
```

Arrête d'abord `api` s'il tourne dans Docker, car il occupe le même port. Pour créer ton
accès : `pnpm --filter api cli add-user moi@exemple.fr`.

| Commande | Effet |
|---|---|
| `pnpm test` | Tests unitaires de l'API et du dashboard, sans Docker |
| `pnpm test:integration` | L'API complète, avec les vrais Postgres et Redis. SendGrid et Firebase sont simulés |
| `pnpm build` | Compile l'API, construit le dashboard et vérifie ses types |

Pour une seule app : `pnpm turbo run test --filter=web`. Lance toujours les tests depuis la
racine : Turbo recompile l'API avant de la tester.

**Changer de version** : modifie `.version` pour l'app ou `.nvmrc` pour Node, puis lance
`pnpm sync-versions`, et `pnpm install` si c'était Node. Ne modifie pas les copies (`package.json`,
`Dockerfile`, `docker-compose.yml`, `Chart.yaml`) : la CI échoue si l'une d'elles diffère.

## Tester un vrai push

Pas besoin d'app mobile : la boutique de démo peut recevoir les push dans ton navigateur.

1. Sur [console.firebase.google.com](https://console.firebase.google.com), crée un projet.
   Google Analytics est facultatif.
2. Sur la page du projet, clique sur l'icône Web, donne un nom et enregistre l'application.
   Copie le bloc `firebaseConfig`.
3. Paramètres, Général, onglet Cloud Messaging, section Configuration Web, Certificats Web
   Push : « Générer une paire de clés ». Copie la clé publique.
4. Paramètres, onglet Comptes de service : « Générer une clé privée ». Un fichier `.json`
   se télécharge.
5. Dans le dashboard, app `boutique`, « Accès et réglages » : dépose ce fichier.
6. Dans `.env`, mets `DRY_RUN=false`, puis lance `docker compose up -d`.
7. Dans la [boutique de démo](http://localhost:3102), ouvre « Recevoir de vrais push dans ce
   navigateur », colle le bloc et la clé publique, puis inscris le navigateur.
8. Clique sur « Panier oublié » : la notification s'affiche.

Si rien n'apparaît, regarde le journal du dashboard. S'il indique « Envoyé », c'est l'ordinateur
qui la masque : vérifie ses réglages de notifications et le mode Ne pas déranger. Les boutons
qui envoient un email échouent tant que `SENDGRID_API_KEY` est vide.

## Mettre à jour

Décompresse la nouvelle version dans un dossier vide, pas par-dessus l'ancienne. Sinon, des
fichiers supprimés entre-temps restent en place et font échouer le build.

```bash
mv notify notify-ancien
# décompresse notify.zip ici, puis :
cp notify-ancien/.env notify/
cp -r notify-ancien/secrets notify-ancien/env notify/
cd notify && docker compose up --build -d --wait
```

Docker retrouve ta base grâce au `name: notify` de `docker-compose.yml`, et elle se
met à jour toute seule au démarrage. Recopie aussi la police de `apps/web/public/fonts/`
si tu l'as ajoutée, et `.git` si le projet est dans un dépôt.

## Brancher une app

1. **Dashboard, « Ajouter une app »** : un identifiant et l'expéditeur de ses emails. La clé
   s'affiche une seule fois, avec les deux variables à copier dans l'app :
   `NOTIFY_URL` et `NOTIFY_API_KEY`.
2. **Onglet « Messages »** : un message par événement, en email, en push ou les deux.
   `{{numero}}` est remplacé par `data.numero`. L'aperçu et l'envoi de test sont sur la page.
3. **Dans l'app**, copie `client/notify.ts` côté serveur et appelle-le. La page du message
   donne le code exact :

```ts
notify({
  userId: user.id,
  email: user.email,
  event: 'order.shipped',
  idempotencyKey: `order${order.id}:shipped`, // le même appel rejoué ne part qu'une fois
  data: { numero: order.id, prenom: user.firstName },
}).catch((e) => logger.error(e)); // une notif ratée ne doit pas bloquer la commande
```

4. Pour le push, l'app mobile envoie son *Firebase Installation ID* à ton backend,
   qui appelle `registerDevice(user.id, { fid })`. Il arrive par `onRegistered` après
   un appel à `register()`. Une app qui a encore un ancien token peut passer
   `{ token }`, que [Firebase a déprécié](https://firebase.google.com/docs/cloud-messaging/migrate/tokens-to-fids).

## Qui a accès à quoi

- **Une app** s'identifie par sa clé. Elle n'envoie que ses propres messages, à ses propres
  appareils. Sans clé valide, l'API répond 401. Seule l'empreinte de la clé est enregistrée.
- **Changer une clé sans coupure** : crée la nouvelle, déploie l'app avec, puis révoque
  l'ancienne. Le dernier appel de chaque clé est affiché, pour vérifier qu'elle ne sert plus.
- **Une personne** se connecte au dashboard avec un compte créé par `add-user`, retiré par
  `remove-user`. Tous les comptes ont les mêmes droits, sur toutes les apps.

## Certificats et clés

| Quoi | Combien | Où | Expire |
|---|---|---|---|
| Clé d'accès au service | une ou plusieurs par app | Dashboard, « Accès et réglages » | Non, elle se révoque |
| Clé SendGrid | une pour tout le service | Variable `SENDGRID_API_KEY` | Non |
| Domaine d'envoi des emails (SPF, DKIM) | un par domaine | DNS du domaine, authentifié dans SendGrid | Non |
| Clé Firebase (`.json`) | une par app | Dashboard, « Accès et réglages » | Non |
| Clé de chiffrement des clés Firebase | une pour tout le service | Variable `ENCRYPTION_KEY` | Non |
| Clé APNs (`.p8`), pour l'iPhone | une pour toutes tes apps, ou une par app | Console Firebase de chaque app, pas ici | Non |
| Certificat HTTPS | un par adresse web | Créé par cert-manager | Renouvelé tout seul |

**Emails.** Dans SendGrid, crée une clé limitée à « Mail Send », puis authentifie le domaine
de chaque expéditeur (Settings, Sender Authentication) : il donne les enregistrements DNS à
ajouter. Les statistiques SendGrid se filtrent par app, grâce à la catégorie du même nom.

**Suivre les emails après l'envoi.** Sans cette étape, le dashboard sait seulement que
SendGrid a accepté l'email. Avec elle, il montre aussi ceux qui sont livrés, ouverts,
cliqués ou rejetés, et pourquoi.

1. Dans SendGrid, Settings, Mail Settings, Event Webhooks : crée un webhook vers
   `https://<adresse du dashboard>/webhooks/sendgrid`. Coche Delivered, Dropped, Bounced
   et Spam Reports, puis Opened et Clicked si tu les mesures.
2. Active « Signed Event Webhook » et enregistre. Rouvre le webhook pour copier sa clé
   publique.
3. Mets cette clé dans la variable `SENDGRID_WEBHOOK_KEY` de l'API et redémarre-la. Sans
   clé, l'adresse répond 404. Avec elle, tout appel mal signé est refusé.

SendGrid doit pouvoir joindre cette adresse depuis internet. Si ton dashboard n'est ouvert
qu'en interne, expose seulement ce chemin.

L'ouverture se mesure avec un pixel invisible, et le service garde l'heure d'ouverture de
chaque email. D'après la [FAQ de la CNIL](https://cnil.fr/fr/faq-recommandation-pixels-courriers-electroniques),
il faut pour cela le consentement du destinataire. Sans ce consentement, vérifie dans
SendGrid (Settings, Tracking) que « Open Tracking » est désactivé, car il peut l'être ou non
selon le compte. La ligne « Ouverts » du dashboard disparaît alors.

**Ajouter le push à une app**

1. Console Firebase, Paramètres, onglet Comptes de service : « Générer une clé privée ».
2. Dashboard, « Accès et réglages » : dépose le fichier `.json`. Le service le vérifie auprès
   de Google, le chiffre, et s'en sert dès le push suivant, sans redémarrage.
3. iPhone : dans la console Firebase, onglet Cloud Messaging, importe la clé `.p8` créée sur
   le compte Apple Developer. Choisis une clé qui couvre la production.

**Remplacer une clé Firebase** : dépose la nouvelle au même endroit. Supprime ensuite
l'ancienne dans Google Cloud (IAM, Comptes de service, Clés). Le dashboard affiche le début
de l'identifiant de celle en place.

**`ENCRYPTION_KEY`** chiffre ces clés en base. Crée-la avec `openssl rand -base64 32` et
garde-la dans ton gestionnaire de mots de passe : si elle change, les clés Firebase sont à
déposer de nouveau. Docker Compose en contient une de test, à remplacer dans `.env`.

Tu peux aussi garder tes clés en fichiers : `secrets/<app>.json` en local,
`env/<environnement>/firebase/<app>.json` pour l'accp et la prod. Une clé déposée dans le
dashboard passe avant.

**Savoir si une clé pose problème** : le dashboard affiche le projet Firebase relié à
chaque app et la cause des échecs, par exemple « clé APNs absente ou révoquée » ou le
message renvoyé par SendGrid.

Ne mets jamais ces fichiers dans Git : `.env`, `secrets/` et `env/` y sont déjà ignorés.

## Lire les KPI

- **Périodes** : temps réel (les 60 dernières minutes), aujourd'hui, 7, 30 ou 90 jours, ou
  des dates au choix, jusqu'à un an. Les jours sont ceux du fuseau `TIMEZONE`.
- **Mise à jour** : toutes les 3 secondes en temps réel, 10 secondes pour aujourd'hui, une
  minute pour les autres périodes en cours. Elle s'arrête quand l'onglet est masqué.
- **Évolution** : par rapport à la même durée juste avant. Aujourd'hui à 15 h se compare à
  hier jusqu'à 15 h.
- **Taux de réussite** : messages partis, sur ceux partis ou en échec. Un push sans
  appareil n'est pas un échec, il est compté à part.
- **Emails livrés** : part des livrés parmi ceux dont SendGrid a donné des nouvelles. Les
  ouvertures déclenchées par Apple Mail, sans lecture réelle, sont ignorées.
- **Délai d'envoi** : entre l'appel de l'app et le départ du message.
- **Journal** : chaque envoi, avec son état et son erreur, à retrouver par utilisateur ou
  par adresse email. L'adresse est effacée après `CONTENT_RETENTION_DAYS`. Le contenu n'est
  jamais affiché, il peut contenir un code ou un lien personnel.

## Déployer sur Kubernetes

Deux environnements : `accp` et `prod`, chacun dans son namespace, `notify-accp` et
`notify-prod`. Il te faut un cluster avec un ingress controller, cert-manager et un
`ClusterIssuer` nommé `letsencrypt`, et, pour chaque environnement, un Postgres et un
Redis. Ce Redis doit avoir `maxmemory-policy noeviction` et la persistance activée, donc
pas celui de ton cache.

**1. Les secrets, dans `env/accp/` et `env/prod/`**

| Fichier | Contenu |
|---|---|
| `api.env` | Connexions, clés SendGrid, `ENCRYPTION_KEY`. Modèle : `env/api.env.example` |
| `firebase/<app>.json` | Facultatif : les clés Firebase que tu ne déposes pas dans le dashboard |
| `kubeconfig` | L'accès au cluster, limité à cet environnement. Créé à l'étape 2 |

Git les ignore, donc personne d'autre ne les a : garde-en une copie dans ton gestionnaire de
mots de passe.

**2. Dans le cluster**, une fois par environnement. Pour l'accp :

```bash
./helm/ci-kubeconfig.sh notify-accp > env/accp/kubeconfig   # crée le namespace et son accès
./helm/secrets.sh accp                                      # envoie api.env et firebase/
```

Relance `secrets.sh` après chaque changement de secret. Il refuse de remplacer une
`ENCRYPTION_KEY` déjà en service, car les clés Firebase déposées deviendraient illisibles.

Si tes images sont privées, crée aussi un secret pour les lire et mets son nom dans
`image.pullSecret` :

```bash
kubectl -n notify-accp create secret docker-registry ghcr --docker-server=ghcr.io \
  --docker-username=<compte> --docker-password=<token avec read:packages>
```

**3. Dans `helm/notify/values-accp.yaml` et `values-prod.yaml`** : `dashboard.host`,
l'adresse du dashboard. Si une app tourne hors du cluster, remplis aussi `api.host`.

**4. Dans GitHub**, onglet Settings du dépôt

| Où | Nom | Valeur |
|---|---|---|
| Environments | `accp` et `prod` | À créer |
| Secret de chaque environnement | `KUBECONFIG` | Contenu de `env/<environnement>/kubeconfig` |
| Variable du dépôt | `DEPLOY` | `true` |

L'API du cluster doit être joignable depuis les serveurs de GitHub. Sinon, utilise un
runner auto-hébergé.

**5. Déployer**

- **En accp** : pousse sur `main`. GitHub teste, publie les images et déploie.
- **En prod** : onglet Actions, « Déploiement », « Run workflow », environnement `prod`. C'est
  le dernier commit de `main` qui part : vérifie d'abord qu'il est validé en accp.

Si une version ne démarre pas, le job échoue et l'ancienne continue de répondre.

Crée enfin ton accès au dashboard :

```bash
kubectl -n notify-accp exec deploy/notify-api -- node dist/cli.js add-user moi@exemple.fr
```

Pour déployer sans GitHub :

```bash
helm upgrade --install notify helm/notify -n notify-accp -f helm/notify/values-accp.yaml \
  --set image.registry=... --set image.tag=...
```

## Charte graphique

Les couleurs viennent de la page Confluence
[Charte graphique des couleurs](https://dv-group.atlassian.net/wiki/spaces/SC/pages/182026265)
et sont toutes déclarées en haut de `apps/web/app/styles/base.css`. Le bleu `#3EA2F7` est
trop clair pour du texte sur fond blanc : il colore les boutons et souligne les liens, dont
le texte reste en `#17223E`.

Les titres sont en Borna et les textes en Inter. Inter est fournie avec le dashboard. Borna
est sous licence : dépose son fichier dans `apps/web/public/fonts/Borna-Medium.woff2`, en
vérifiant que votre licence couvre l'usage sur le web. En attendant, seuls les postes où
Borna est installée l'affichent, et les autres voient les titres en Inter.

La page Confluence ne contient pas de logo : le nom écrit en haut de la barre latérale
(`apps/web/components/app-shell.tsx`) est l'endroit où le mettre.

La mise en page suit le découpage de `@si-dvgroup/layout` (barre latérale, barre du haut,
page), sans utiliser ces packages : ils sont privés et demandent un jeton GitHub.

## Référence

| Route | Rôle |
|---|---|
| `POST /notify` | `{ userId, event, idempotencyKey, email?, data? }` : un envoi par canal activé dans le message |
| `POST /devices` | `{ userId, fid }` : enregistre un appareil |
| `DELETE /devices` | `{ fid }` : le retire, à la déconnexion |
| `POST /webhooks/sendgrid` | Réservée à SendGrid, qui signe ses appels |

L'en-tête `X-Api-Key` identifie l'app. Les routes `/admin` servent au dashboard et ne sont
jamais exposées par le chart Helm.

| Variable de l'API | Rôle | Défaut |
|---|---|---|
| `DATABASE_URL`, `REDIS_URL` | Connexions | obligatoires |
| `SENDGRID_API_KEY` | Envoi des emails | |
| `SENDGRID_API_URL` | `https://api.eu.sendgrid.com` pour un sous-compte UE | `https://api.sendgrid.com` |
| `SENDGRID_WEBHOOK_KEY` | Clé publique du webhook, pour suivre les emails | |
| `DRY_RUN` | `true` : rien n'est envoyé | `false` |
| `ENCRYPTION_KEY` | Chiffre les clés Firebase déposées dans le dashboard | |
| `FCM_DIR` | Dossier des clés Firebase en fichiers | `./secrets` |
| `TIMEZONE` | Fuseau des statistiques et des dates | `Europe/Paris` |
| `CONTENT_RETENTION_DAYS` | Ensuite, le contenu des messages est effacé. Les stats restent. | `30` |

Le dashboard a deux variables : `API_URL`, l'API qu'il appelle, et `NOTIFY_URL`, l'adresse
qu'il affiche aux apps avec leur clé.

**Changer la base** : ajoute un fichier dans `apps/api/migrations/`. Il est appliqué au
démarrage, pendant que l'ancienne version tourne encore : ajoute des colonnes avant
d'en supprimer.
