# AGENTS.md

Service de notifications partagé par plusieurs apps : une app signale un événement, l'API envoie
l'email (SendGrid, ou une boîte Microsoft 365) et le push (Firebase), un dashboard suit et règle le
tout. L'usage et
le déploiement sont dans [README.md](README.md), l'emploi depuis une app dans
[docs/using-notify.md](docs/using-notify.md), les technos dans [docs/stack.md](docs/stack.md).

## Commandes

Depuis la racine :

```bash
pnpm install
docker compose up -d postgres redis   # pour dev et test:integration
pnpm dev                # API sur 3100, dashboard sur 3000
pnpm build              # vérifie aussi les types du dashboard et de ses tests
pnpm test               # tests unitaires, sans Docker
pnpm test:integration   # API complète avec Postgres et Redis, environ 30 secondes
pnpm test:e2e           # dashboard et API ensemble, dans un navigateur, environ 40 secondes
pnpm sync-versions      # après avoir changé .version ou .nvmrc
pnpm check-lines        # aucun fichier au-dessus de 100 lignes
```

Un seul test :

```bash
pnpm turbo run build --filter=api && pnpm --filter api exec node --test --test-name-pattern="DRY_RUN" test/unit/email.processor.test.mjs
pnpm --filter web exec vitest run test/period.test.ts -t "30 jours"
pnpm turbo run build && pnpm --filter e2e test:e2e -g "suspendue"
```

- Les tests de l'API portent sur `dist/` : sans recompiler, ils testent l'ancien code.
- Dans `apps/api/test/*.test.mjs`, les tests d'un fichier se suivent et partagent leurs données :
  lance le fichier entier. Ses étapes sont dans le dossier du même nom, dans l'ordre de ses imports. Chaque fichier a sa base Postgres et sa base Redis, d'un numéro
  différent (`start(n)`, dans `service/start.mjs`).
- `e2e/service.ts` démarre tout pour les tests du navigateur, avec des doublures de SendGrid, de
  Microsoft 365 et du fournisseur d'identité, et les données de la commande `demo`. Toute erreur dans la console du
  navigateur fait échouer le test. Une nouvelle page s'ajoute à la liste de `pages.spec.ts`, qui
  vérifie sa largeur et son accessibilité.
- Il n'y a ni linter ni formateur.

## Règles du code

- **100 lignes au plus par fichier**, tests, styles et réglages compris. `pnpm check-lines` le vérifie, et
  la CI aussi. Ses quelques exceptions sont dans `scripts/check-lines.mjs`, avec leur raison. Un fichier
  qui dépasse s'occupe de plusieurs sujets : sépare-les, ne resserre pas les lignes.
- **Les noms de fichiers et de fonctions sont en anglais.** Le reste est en français, voir « Langue ».
- **Dans l'API**, un service trop long se découpe dans un dossier à son nom (`notify/`, `microsoft/`,
  `admin/sso/`). Une classe s'ajoute à `providers.ts`, une route à `controllers.ts`, où l'ordre compte.
- **Dans le dashboard**, un composant par fichier. Les styles sont dans `app/styles/`, dans l'ordre
  d'`index.css`.

## Architecture

**Parcours d'une notification** (`apps/api/src`). `POST /notify` identifie l'app par sa clé
(`ApiKeyGuard`), remplit les modèles, écrit une ligne `notifications` par canal, puis met en file
un job BullMQ dont l'identifiant est celui de la ligne. `EmailProcessor` et `PushProcessor`
envoient et enregistrent le résultat.

- **Postgres fait foi, pas Redis.** Un job perdu est remis en file par `MaintenanceService` tant
  que la ligne est `queued`. Un worker ne traite donc que ce que `loadPending` lui rend
  (`notify/pending.service.ts`).
- **Contenu d'un message** : `fill.ts` remplit les variables à la demande de l'app, en protégeant
  chaque valeur selon l'endroit où elle va. `email.ts` habille le texte simple (`markup.ts`) au
  moment de l'envoi. L'aperçu du dashboard passe par les mêmes fonctions, jamais par une copie.
- **Refus** (`opt_outs`) : une ligne par message et par canal refusés. Vérifié à la demande de
  l'app, puis juste avant l'envoi. Sans effet sur un message sans `label`, qui part toujours.
- **Pas de doublon** : unicité sur (app, `idempotencyKey`, canal). SendGrid n'a pas
  d'équivalent : sans réponse de sa part, un seul nouvel essai, d'où `accepted` et `unconfirmed`
  dans le job.
- **Un job n'est dans Redis que s'il reste à envoyer** : il en sort dès qu'il est traité, sinon
  BullMQ refuserait de reprendre le même identifiant après une suspension ou un renvoi.
- **Regroupement** (`messages.group_minutes`, `group.ts`) : le premier message attend, les suivants
  prennent sa date (`notify/insert.ts`). Au départ, `gather`
  (`notify/gather.service.ts`) les réunit dans la ligne de
  l'un d'eux et passe les autres en `grouped`. Le contenu réuni est écrit en base : un nouvel essai
  repart avec le même.
- **Pièces jointes** (`files.ts`) : dans Postgres, une fois par contenu et par app, jusqu'au départ de
  l'email. Le ménage les efface ensuite, et `notification_files` n'en garde que le nom.
- **L'ordre de passage** dépend de ce que l'app a déjà en attente (`priority`, dans
  `notify/queue.service.ts`) : un envoi en masse ne retarde pas les autres apps.
- **Date de départ** : `send_at` est la date que demande l'app, `due_at` celle où le message peut
  partir, horaires compris. BullMQ le garde jusque-là (`delay`), et `loadPending` vérifie encore
  l'heure au dernier moment. Les calculs d'horaires sont dans `schedule.ts`, en SQL.
- **Email de secours** (`mail.ts`) : une panne de SendGrid fait passer les emails par `SMTP_URL`
  pendant une minute. Une erreur propre à un email (adresse ou expéditeur refusé) ne change pas de
  serveur. `notifications.via` et `error` disent lesquels sont partis ainsi, et pourquoi.
- **Microsoft 365** (`microsoft.ts` lui parle, `microsoft/` garde l'inscription) : un email
  y passe si l'app a donné `from` (`notifications.sender`), ou si c'est son réglage
  (`apps.email_provider`). L'adresse doit être dans `apps.senders`, que seul un administrateur change :
  elle est vérifiée à la demande de l'app, puis juste avant l'envoi. Jamais de serveur de secours, qui
  écrirait au nom d'une personne sans passer par sa boîte.
- **Le tour d'un email dans sa boîte** (`mailboxes`, `microsoft/turns.service.ts`) : Microsoft limite le rythme de chaque
  boîte. Postgres donne à l'email son heure, et BullMQ le garde jusque-là : il n'occupe pas de place,
  et ne perd pas d'essai.
- **App suspendue** (`apps.paused_at`) : `/notify` accepte et enregistre, sans mettre en file.
  `loadPending` ne rend rien pour elle. La reprise passe par `enqueueWaiting`
  (`notify/requeue.service.ts`).
- **Erreurs** : `UnrecoverableError` arrête tout de suite, toute autre erreur est réessayée
  (10 essais espacés). Le message est affiché tel quel dans le dashboard. `MailError.setting` dit
  qu'un réglage est en cause, donc à signaler par une alerte. Un secret Microsoft refusé se réessaie :
  il se remplace dans le dashboard, et les emails l'attendent.
- **Cloche** (canal `inbox`) : rien à envoyer, la ligne est `sent` dès la demande. Elle ne passe par
  sa file que pour attendre une date ou la reprise de l'app. Les statistiques la comptent à part
  (`LEFT`, dans `admin/stats/sql.ts`).
- **Clés Firebase** : celle du dashboard, chiffrée en base (`SecretBox`, liée à son app), passe
  avant le fichier `<FCM_DIR>/<app>.json`. Elle est relue à chaque envoi, donc remplaçable sans
  redémarrage.
- **Assistant des push** (`FirebaseSetupService`) : avec cette clé, il enregistre l'app dans
  Firebase pour chaque type d'appareil, et garde les fichiers de configuration en base. Chaque
  étape peut être relancée : `FirebaseProject` reprend ce qui existe déjà chez Google.
- **Clé de chiffrement** : chaque secret en base est dans la liste `SECRETS` de `rekey.ts`. Un nouveau
  secret qui n'y est pas serait perdu au prochain changement de clé.
- **Deux pools Postgres** : les KPI et le journal passent par `STATS_DB`, pour ne jamais prendre
  les connexions des envois. Des KPI longs à calculer servent à tous ceux qui les regardent
  (`SharedResults`).

**Alertes** (`apps/api/src/alerts`). `AlertsService` ouvre et ferme : une seule alerte ouverte par
(app, `key`). `AlertWatcher` mesure chaque minute, `AlertDispatcher` compare les alertes aux règles
et envoie.

- **Rien n'est gardé en mémoire** : à chaque passage, les règles sont relues et comparées à ce qui
  a déjà été annoncé (`alert_notices`). Un redémarrage n'oublie ni alerte ni relance.
- **Les messages d'alerte ne passent pas par BullMQ** mais par `alert_deliveries`, pour partir même
  si Redis est tombé. Les push d'alerte n'utilisent pas Firebase, pour la même raison.
- `AlertsService.found` ne lève jamais d'erreur : alerter ne doit pas gêner un envoi.
- **Une alerte ne nomme jamais un utilisateur**, ni la boîte d'où part un email : elle peut partir
  dans un salon, et `forgetUser` ne l'efface pas.
- `alone` (`db.ts`) réserve une tâche à un seul serveur à la fois.

**Accès** : les apps ont une clé (`/notify`, `/devices`, `/preferences`, `/alerts`), le dashboard une
session (`/admin`, jamais exposé par le chart Helm), SendGrid signe son webhook. La page des
préférences n'a que le lien chiffré reçu par email (`/public`, appelé par le serveur du dashboard).

- **Chaque route de `/admin` annonce le droit qu'elle exige** avec `@Needs` : `read`, `write` ou
  `delete` sur l'app de l'adresse, `admin`, ou `session`. Sans lui, `SessionGuard` la ferme à
  tous, et un test parcourt toutes les routes. Les droits sont relus à chaque requête.
- **Rôles par groupe** : `user_roles.by_group` les distingue de ceux donnés à la main. Seule une
  connexion les change (`syncRoles`, dans `admin/sso/groups.service.ts`).
- Une route `session` filtre elle-même ce qu'elle renvoie, avec `Access.apps('read')`.
- Le dashboard cache ce que les droits ne permettent pas, mais c'est l'API qui refuse.
- **Réglages du compte de l'entreprise** (table `sso`) : ceux déposés (`draft`) ne remplacent ceux qui
  servent (`live`) qu'après une connexion réussie d'un administrateur. Un réglage faux ne ferme donc la
  porte à personne. Ils sont relus à chaque connexion, sans redémarrage.
- **Compte de l'entreprise** (`admin/sso/`) : l'adresse email ne relie une personne à son accès
  qu'à sa première connexion, si le fournisseur en répond (`companyEmail`). Ensuite, seul compte
  `users.sso_subject`. `test/provider.mjs` est un faux fournisseur, pour les tests.
- **Faux Microsoft 365** : `test/microsoft.mjs`. `MICROSOFT_LOGIN_URL` et `MICROSOFT_GRAPH_URL` y
  mènent. Le début de l'adresse d'envoi décide de sa réponse.
- Tout changement s'inscrit dans l'historique (`HistoryService.record`), jamais avec un secret.

**Dashboard** (`apps/web`). Le navigateur ne parle jamais à l'API : lectures dans `lib/api.ts`,
écritures dans les Server Actions `lib/*-actions.ts`. Seul le push d'essai appelle Google depuis
le navigateur (`lib/browser-push.ts`). Un formulaire dont React gère les valeurs a besoin de
`onReset={keepValues}` : sinon, ses cases n'affichent plus ce qui vient d'être enregistré. Une action
qui a besoin d'autre chose que ses champs passe par `useFormAction`, jamais par `action.bind(...)`,
qui peut faire tourner Next en boucle. Un assistant (`components/assistant.tsx`) relit où il en est
dans l'API à chaque étape, et ne retient rien. La page publique des préférences est un formulaire HTML
ordinaire, sans Server Action : elle doit marcher sans JavaScript.

**À modifier ensemble**, rien ne le vérifie automatiquement :

- `apps/web/lib/types/` recopie à la main les réponses de l'API ;
- `apps/web/lib/variables.ts` et `apps/api/src/render.ts` partagent la syntaxe `{{variable}}` ;
- `LEVELS` (`alerts/level.ts`), le type Postgres `alert_level`, `apps/web/lib/alerts.ts` et
  `client/notify.ts` : les mêmes niveaux, dans le même ordre ;
- `Status` (`notify/notification.ts`), la contrainte Postgres `notifications_status_check`, `CONDITIONS`
  (`admin/log-matching.ts`) et `client/notify.ts` : les mêmes états d'un envoi ;
- `PROVIDERS` (`notify/notification.ts`), la contrainte Postgres `apps_email_provider_check` et `Provider`
  (`apps/web/lib/types/`) : ce qui peut envoyer un email ;
- `nextStep` (`apps/web/lib/alert-steps.ts`) reconnaît les alertes du service à leur `key` ;
- `client/notify.ts` est recopié dans d'autres dépôts : l'API doit rester compatible avec les
  anciennes copies, et `docs/using-notify.md` décrit ce qu'il fait et ce que l'API répond.

## Pièges

- **`DRY_RUN=false` envoie de vrais emails et push.** Vérifie `.env` avant de lancer le service
  ou de déclencher un envoi. Sans cette variable, Docker Compose simule, mais `pnpm dev` envoie.
  Les essais partent même en simulation, mais ne vont qu'à la personne qui les demande : le push de
  l'assistant à son navigateur, l'email de Microsoft 365 à son adresse. Ceux des moyens d'alerte
  partent aussi.
- **`env/accp`, `env/prod`, `secrets/` et `.env` contiennent de vrais secrets.** N'affiche pas
  leurs valeurs. `env/api.env.example` liste les variables.
- **Migrations** (`apps/api/migrations`) : appliquées au démarrage, pendant que l'ancienne version
  répond encore. Ajoute avant de supprimer, et ne modifie jamais un fichier déjà appliqué.
- **`apps/web` se déploie sous le nom `dashboard`** : service Compose, image, ressources Helm.
- **Imports de l'API** : modules ES, donc avec l'extension `.js` (`./render.js` pour `render.ts`).
- **`client/notify.ts` et `apps/demo-app`** : Node les lance sans compilation ni installation.
  Aucune dépendance, et pas de syntaxe TypeScript à transformer (`enum`, propriétés de
  constructeur). `client/bell/` ne dépend que de React. Le `package.json` de `client/` ne sert
  qu'à tester ces fichiers.
- **Variables d'environnement** : Turbo ne transmet aux tâches que celles de `turbo.jsonc`.
- **Images Docker** : construites depuis la racine, et `.dockerignore` exclut tout par défaut. Un
  nouveau dossier utile au build doit y être ajouté. Sur Kubernetes, le disque est en lecture
  seule, sauf `/app/apps/web/.next/cache`.
- **Versions** : `.version` (l'app) et `.nvmrc` (Node) font foi. Change-les là, jamais dans leurs
  copies, puis lance `pnpm sync-versions`, et `pnpm install` pour Node. La CI refuse un écart.

## Langue

Tout est en français, sauf les noms dans le code : interface, erreurs, commentaires, noms des tests, documentation. Le
dashboard et les erreurs qu'il affiche vouvoient, la documentation tutoie. Les commentaires disent
pourquoi, pas quoi.
