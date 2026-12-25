# Utiliser notify depuis une app

Ton app dit ce qui vient de se passer, par exemple « la commande 42 est expédiée ». Le service choisit
le texte, l'envoie par email, en push ou dans la cloche, réessaie en cas de panne et garde une trace.

| Tu veux | Va voir |
|---|---|
| Envoyer un premier message | [Démarrer](#démarrer) |
| Programmer, annuler, envoyer à plusieurs, joindre un fichier | [Choisir comment part un message](#choisir-comment-part-un-message) |
| Des notifications sur téléphone ou dans le navigateur | [Les push](#les-push) |
| Afficher les messages dans l'app | [La cloche](#la-cloche) |
| Laisser les gens refuser un message, effacer un compte | [Les personnes](#les-personnes) |
| Prévenir ton équipe d'une panne | [Signaler un problème](#signaler-un-problème) |
| Appeler le service sans TypeScript | [Sans TypeScript](#sans-typescript) |
| Comprendre une réponse ou une erreur | [Réponses et erreurs](#réponses-et-erreurs) |

## Démarrer

### 1. Crée l'app dans le dashboard

« Ajouter une app » demande un identifiant et l'expéditeur de ses emails. Une app représente ton
application entière, pas chacun de ses utilisateurs. Sa clé s'affiche **une seule fois** : copie-la tout
de suite. Il te faut pour cela le droit « Modifier » sur toutes les apps. Sans lui, demande la clé à un
administrateur.

Crée une clé par environnement : l'accp et la prod sont deux services séparés, avec chacun leurs
messages.

### 2. Donne deux variables à ton backend

```bash
NOTIFY_URL=http://notify-api.notify-accp:3100
NOTIFY_API_KEY=la-clé-affichée-par-le-dashboard
```

| Ton app tourne | `NOTIFY_URL` |
|---|---|
| Dans le même cluster | `http://notify-api.<namespace>:3100`, soit `notify-accp` ou `notify-prod`. Rien n'est à ouvrir sur internet |
| Ailleurs | L'adresse en `https://` choisie dans `api.host`, au déploiement du service |
| Sur ton poste, avec le service dans Docker | `http://localhost:3100` |

`NOTIFY_API_KEY` est un secret. Elle reste côté serveur : jamais dans une variable `NEXT_PUBLIC_…`, ni
dans une app mobile, ni dans Git.

### 3. Copie le client

Copie [`client/notify.ts`](../client/notify.ts) dans ton app, par exemple dans `lib/notify.ts` avec Next
ou `src/notify.ts` avec Nest. C'est un seul fichier, sans rien à installer. Il réessaie tout seul si le
service ne répond pas.

### 4. Écris le message

Dans le dashboard, onglet « Messages » de l'app : un message par événement, en email, en push, dans la
cloche, ou les trois. `{{numero}}` y est remplacé par `data.numero`. Le texte se change ensuite sans
toucher à ton app.

### 5. Envoie-le

```ts
import { notify } from '@/lib/notify';

notify({
  userId: user.id,
  email: user.email,
  event: 'order.shipped',
  idempotencyKey: `order${order.id}:shipped`,
  data: { numero: order.id, prenom: user.firstName },
}).catch((e) => logger.error(e)); // une notif ratée ne doit pas bloquer la commande
```

| Champ | Rôle |
|---|---|
| `userId` | L'identifiant de la personne dans ton app. Il relie ses appareils, sa cloche et ses choix |
| `email` | Son adresse. Sans elle, l'email ne part pas, mais les autres canaux si |
| `event` | Le nom du message écrit dans le dashboard, dont la page donne le code exact |
| `idempotencyKey` | Ce qui rend cet envoi unique. Le même appel rejoué ne part qu'une fois |
| `data` | Les valeurs des `{{variables}}` |

**Choisis bien `idempotencyKey`** : l'objet concerné et ce qui lui arrive, comme `order42:shipped`. Avec
une date ou un nombre au hasard, un appel rejoué enverrait un doublon.

**Appelle `notify` une fois tes données enregistrées**, pas au milieu d'une transaction qui peut encore
échouer. N'attends pas sa réponse pour répondre à la personne : si le service ne répond pas, les
3 essais peuvent durer plus de 15 secondes.

### 6. Vérifie

Le dashboard montre l'envoi dans le journal, avec son état et la cause d'un échec. En local, avec
`DRY_RUN=true`, tout fonctionne mais rien ne part : c'est le réglage par défaut de Docker Compose.

## Choisir comment part un message

Par défaut, il part dès que possible, entre 8 h et 18 h. Un message demandé le soir attend donc le
lendemain matin. Un code de connexion ou un mot de passe oublié ne peut pas attendre : coche « Envoyer à
toute heure » sur la page de ce message.

| Tu veux | Ajoute à l'appel |
|---|---|
| L'envoyer plus tard | `sendAt: new Date('2027-01-04T09:00:00+01:00')`, dans l'année qui vient |
| Qu'il ne parte plus s'il a trop attendu | `ttl: 900`, en secondes, 28 jours au plus |
| Joindre un fichier à l'email | `attachments: [{ filename: 'devis-12.pdf', content: buffer }]` |
| Écrire depuis une boîte Microsoft 365 | `from: session.user.email` |

- **Pièces jointes** : 10 fichiers et 5 Mo au plus en tout, ou 2 Mo par Microsoft 365. Le service efface
  le fichier une fois l'email parti. Pour un document sensible, un lien vers ton app reste plus sûr : il
  demande de se connecter.
- **`from`** : un administrateur doit d'abord
  [ouvrir cette adresse à l'app](../README.md#envoyer-depuis-une-boîte-microsoft-365). Prends-la dans ta
  session, côté serveur : si elle vient du navigateur, chacun peut écrire au nom d'un autre.

**Annuler un message qui n'est pas encore parti**, comme le rappel d'un rendez-vous déplacé :

```ts
const canceled = await cancelNotification(`rdv${rdv.id}:rappel`); // faux s'il est trop tard
```

**Écrire à plusieurs personnes** : `notifyMany` remplace une boucle d'appels, jusqu'à 1 000 personnes.
`data` vaut pour toutes, et chacune peut le compléter.

```ts
await notifyMany({
  event: 'reunion.deplacee',
  idempotencyKey: `reunion${reunion.id}:${reunion.version}`,
  data: { titre: reunion.titre },
  recipients: participants.map((p) => ({
    userId: p.id,
    email: p.email,
    data: { prenom: p.prenom },
  })),
});
```

Si une adresse est fausse, tout l'appel est refusé et rien ne part. Rejoué, il ne double rien. Pour
annuler le message d'une seule personne : `cancelNotification` avec `<idempotencyKey>:<userId>`.

**Ouvrir la bonne page au clic** : remplis « Page à ouvrir » dans le message, par exemple
`/commandes/{{numero}}`. Un push la donne dans `data.link`, et une app mobile ouvre l'écran correspondant.

## Vérifier ses appels avec TypeScript

Un nom d'événement mal écrit, ou une variable oubliée, ne se voit sinon qu'une fois l'app en service.
Copie [`client/notify-types.mjs`](../client/notify-types.mjs) dans ton app, puis lance :

```bash
node --env-file=.env notify-types.mjs src/notify-events.d.ts
```

Le fichier créé décrit les messages du dashboard : garde-le dans Git, et relance la commande quand un
message change. Avec `--check`, elle ne modifie rien et échoue s'il n'est plus à jour, ce qui sert dans la
CI de ton app. Sans ce fichier, `notify` accepte tout.

## Les push

Configure d'abord Firebase avec l'assistant, dans « Accès et réglages » de l'app. Chaque appareil se fait
ensuite connaître de ton backend, qui le transmet au service :

- `registerDevice(user.id, { fid })` à chaque lancement de l'app ;
- `unregisterDevice({ fid })` à la déconnexion, sinon la personne suivante reçoit ses messages.

**Dans une app mobile**, le `fid` (*Firebase Installation ID*) arrive par `onRegistered`, après un appel à
`register()`. Une app qui a encore un ancien token peut passer `{ token }`, que
[Firebase a déprécié](https://firebase.google.com/docs/cloud-messaging/migrate/tokens-to-fids).

**Sur un site web**, avec Next : installe `firebase` et copie
[`apps/demo-app/firebase-messaging-sw.js`](../apps/demo-app/firebase-messaging-sw.js) dans `public/`. Ce
fichier affiche les notifications, et ouvre leur page au clic.

```ts
// app/api/push/route.ts, côté serveur
import { registerDevice, webPushConfig } from '@/lib/notify';

export async function GET() {
  return Response.json(await webPushConfig()); // les réglages donnés à l'assistant
}

export async function POST(req: Request) {
  const { fid } = await req.json();
  await registerDevice(await currentUserId(), { fid }); // l'utilisateur de ta session
  return new Response(null, { status: 204 });
}
```

```ts
// Dans la page, au clic sur un bouton « Activer les notifications »
import { initializeApp } from 'firebase/app';
import { getMessaging, onRegistered, register } from 'firebase/messaging';

export async function enablePush() {
  const { firebase, vapidKey } = await fetch('/api/push').then((res) => res.json());
  const messaging = getMessaging(initializeApp(firebase));
  onRegistered(messaging, (fid) => {
    fetch('/api/push', { method: 'POST', body: JSON.stringify({ fid }) });
  });
  await register(messaging, { vapidKey }); // demande l'autorisation
}
```

## La cloche

Les messages reçus s'affichent dans l'app, avec le nombre de ceux qui n'ont pas été lus.

1. Coche « Afficher dans la cloche de l'app » dans les messages voulus.
2. Dans une app React, copie le dossier [`client/bell/`](../client/bell) et place `<Bell />` dans ton
   en-tête. Ses couleurs se changent dans `styles.ts`.
3. Ajoute sa route. Le navigateur n'appelle que ton app : elle seule sait qui est connecté.

```ts
// app/api/inbox/route.ts
import { getInbox, markRead } from '@/lib/notify';

export async function GET(req: Request) {
  const before = new URL(req.url).searchParams.get('before') ?? undefined;
  return Response.json(await getInbox(await currentUserId(), before));
}

export async function POST(req: Request) {
  const { ids } = await req.json();
  await markRead(await currentUserId(), ids);
  return new Response(null, { status: 204 });
}
```

La cloche ne dépend ni de SendGrid ni de Firebase. Elle n'a pas d'horaires, car elle ne dérange personne,
et marche aussi avec `DRY_RUN=true`. Elle garde les messages pendant 30 jours, sauf si le service a un
autre `CONTENT_RETENTION_DAYS`. Dans une app mobile, `getInbox` donne la même liste.

## Les personnes

**Refuser un message.** C'est possible pour ceux où « Les personnes peuvent refuser ce message » est
coché. `getPreferences(user.id)` donne leurs choix et `url`, une page toute faite où les changer. Ne donne
cette adresse qu'à la personne concernée : elle s'ouvre sans connexion. Pour montrer ces choix dans tes
propres réglages, `setPreference(user.id, 'promo', 'email', false)` en change un.

**Supprimer un compte.** Appelle `forgetUser(user.id)` : ses appareils, ses adresses, ses choix et le
contenu de ses messages sont effacés. Les envois restent comptés dans les statistiques, sous un nom qui
ne mène plus à personne.

## Signaler un problème

Ton app peut aussi prévenir ton équipe. Les règles du dashboard décident de qui est prévenu, et comment.

```ts
import { raiseAlert, resolveAlert } from '@/lib/notify';

raiseAlert({
  level: 'error',
  key: 'paiement', // le même à chaque fois que ce problème revient
  title: 'Les paiements échouent',
  detail: String(error),
}).catch((e) => logger.error(e));

resolveAlert('paiement').catch((e) => logger.error(e)); // quand tout est rentré dans l'ordre
```

| `level` | Sens |
|---|---|
| `log` | À garder en trace, sans déranger |
| `warn` | À surveiller |
| `error` | Quelque chose ne marche plus |
| `critical` | Plus rien ne marche |

N'y mets ni nom ni adresse d'utilisateur : une alerte part dans des boîtes mail et des salons, et
`forgetUser` ne l'efface pas.

## Sans TypeScript

Le service est une API HTTP, que tout langage peut appeler. L'en-tête `X-Api-Key` identifie l'app.

```bash
curl "$NOTIFY_URL/notify" -H "X-Api-Key: $NOTIFY_API_KEY" -H 'Content-Type: application/json' -d '{
  "userId": "42",
  "email": "client@exemple.fr",
  "event": "order.shipped",
  "idempotencyKey": "order42:shipped",
  "data": { "numero": 42 }
}'
```

Un script ou une tâche planifiée peut aussi lever une alerte, avec la clé d'une app créée pour lui :

```bash
curl "$NOTIFY_URL/alerts" -H "X-Api-Key: $NOTIFY_API_KEY" -H 'Content-Type: application/json' \
  -d '{ "level": "critical", "title": "La sauvegarde a échoué" }'
```

| Route | Rôle |
|---|---|
| `POST /notify` | `{ userId, event, idempotencyKey, email?, data?, ttl?, sendAt?, from?, attachments? }` : un envoi par canal activé dans le message |
| `POST /notify/batch` | La même chose avec `recipients: [{ userId, email?, data? }]` au lieu de `userId` et `email` |
| `DELETE /notify` | `{ idempotencyKey }` : annule ce message s'il n'est pas encore parti |
| `GET /events` | Les messages de l'app, leurs canaux et leurs variables, pour `notify-types.mjs` |
| `POST /devices` | `{ userId, fid }` : enregistre un appareil |
| `DELETE /devices` | `{ fid }` : le retire, à la déconnexion |
| `GET /devices/config` | Les réglages Firebase à donner au navigateur, pour qu'il s'inscrive |
| `GET /inbox?userId=` | La cloche de cette personne, 20 messages à la fois. `before` donne la suite |
| `POST /inbox/read` | `{ userId, ids? }` : marque ces messages comme lus, ou tous |
| `GET /preferences?userId=` | Les messages que cette personne peut refuser, ses choix, et la page où elle les change |
| `PUT /preferences` | `{ userId, event, channel, accepted }` : change un de ces choix |
| `DELETE /users` | `{ userId }` : efface tout ce qui mène à cet utilisateur |
| `POST /alerts` | `{ level, title, detail?, key? }` : signale un problème de l'app |
| `POST /alerts/resolve` | `{ key }` : annonce qu'il est réglé |

`sendAt` s'écrit avec son fuseau, comme `2027-01-04T09:00:00+01:00`, et le `content` d'une pièce jointe en
base64. Réessaie après une erreur 5xx ou une absence de réponse, avec la même `idempotencyKey`.

## Réponses et erreurs

`notify` répond dès que le message est accepté, avec une ligne par canal. L'envoi se fait juste après :
son vrai résultat est dans le journal du dashboard.

| `status` | Sens |
|---|---|
| `queued` | Accepté. `dueAt` dit quand il partira, s'il attend |
| `sent` | Déjà parti, ou visible dans la cloche |
| `grouped` | Réuni avec d'autres dans un seul message |
| `skipped` | Personne à joindre : pas d'adresse, ou aucun appareil |
| `refused` | La personne ne veut plus de ce message |
| `failed` | Échec définitif. La cause est dans le journal |
| `canceled` | Annulé avant son départ |

Quand la demande est refusée, `notify` lève une erreur avec ce code et l'explication :

| Code | Cause | Que faire |
|---|---|---|
| 400 | Un champ manque ou n'est pas valable | Lis le message, il nomme ce champ |
| 401 | `NOTIFY_API_KEY` est fausse ou révoquée | Crée une clé dans « Accès et réglages » |
| 403 | L'app n'a pas le droit d'écrire depuis l'adresse `from` | Demande à un administrateur de l'ouvrir |
| 404 | Les push du navigateur ne sont pas configurés | Lance l'assistant des push |
| 409 | `from` est donné, mais le service n'est pas relié à Microsoft 365 | Retire `from`, ou fais relier le service |
| 413 | L'appel est trop lourd | Remplace la pièce jointe par un lien |
| 422 | Aucun message n'est écrit pour cet `event`, ou il ne peut pas être refusé par ce canal | Écris-le dans le dashboard, ou vérifie son nom |
| 429 | Les envois de l'app sont suspendus et trop de messages attendent | Regarde l'alerte dans le dashboard |
| Aucune réponse | Le service est arrêté ou injoignable | Vérifie `NOTIFY_URL`, puis redemande le message avec la même `idempotencyKey` |

## Avant la mise en service

- [ ] La clé de prod est dans les secrets de l'app, et n'est ni dans Git ni dans le navigateur.
- [ ] Les messages écrits en accp sont copiés en prod : « Messages », « Exporter ou importer ».
- [ ] Les messages urgents ont « Envoyer à toute heure ».
- [ ] Chaque `idempotencyKey` vient de l'objet concerné, pas d'une date ni du hasard.
- [ ] Une erreur de `notify` est notée, sans bloquer la personne.
- [ ] `forgetUser` est appelé quand un compte est supprimé.
