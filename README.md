# notify

Un seul service pour les emails et les push de toutes tes apps, avec un dashboard pour
suivre les envois en temps réel, écrire les messages, choisir qui a accès à quoi et être
alerté quand quelque chose ne va pas.

![Les apps signalent un événement, le service envoie les emails par SendGrid ou depuis une boîte Microsoft 365, les push par Firebase, et le dashboard suit le tout et alerte l'équipe](docs/principe.svg)

| Dossier | Contenu |
|---|---|
| `apps/api/` | Service Nest : API, files BullMQ, envois, migrations |
| `apps/web/` | Dashboard Next : KPI, journal des envois, alertes, messages, accès |
| `apps/demo-app/` | Fausse boutique avec des boutons, pour essayer |
| `client/` | Ce que tu copies dans tes apps : `notify.ts` côté serveur, `notify-types.mjs` pour vérifier ses appels, `bell.tsx` pour la cloche |
| `e2e/` | Parcours du dashboard, joués dans un navigateur |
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
  colis expédié, facture au nom d'un vendeur, doublon, 200 commandes d'un coup, paiements en panne...)
  et montre la réponse du service. Le résultat apparaît dans le dashboard, app `boutique`.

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
| `pnpm test:integration` | L'API complète, avec les vrais Postgres et Redis. SendGrid, Microsoft 365 et Firebase sont simulés |
| `pnpm test:e2e` | Le dashboard et l'API ensemble, dans un vrai navigateur. Aucun email ne sort. La première fois : `pnpm --filter e2e exec playwright install chromium` |
| `pnpm build` | Compile l'API, construit le dashboard et vérifie ses types |

Pour une seule app : `pnpm turbo run test --filter=web`. Lance toujours les tests depuis la
racine : Turbo recompile l'API avant de la tester.

**Changer de version** : modifie `.version` pour l'app ou `.nvmrc` pour Node, puis lance
`pnpm sync-versions`, et `pnpm install` si c'était Node. Ne modifie pas les copies (`package.json`,
`Dockerfile`, `docker-compose.yml`, `Chart.yaml`) : la CI échoue si l'une d'elles diffère.

## Tester un vrai push

Pas besoin d'app mobile : tu reçois les push dans ton navigateur.

1. Dans le dashboard, app `boutique`, « Accès et réglages » : clique sur « Configurer les
   push » et suis l'assistant, en cochant « Navigateur ». Il finit par un vrai push d'essai.
2. Pour que les messages des apps partent aussi, mets `DRY_RUN=false` dans `.env`, puis
   lance `docker compose up -d`.
3. Dans la [boutique de démo](http://localhost:3102), clique sur « Recevoir de vrais push
   dans ce navigateur », puis sur « Panier oublié » : la notification s'affiche.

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
2. **Onglet « Messages »** : un message par événement, en email, en push, dans la cloche de l'app,
   ou les trois.
   `{{numero}}` est remplacé par `data.numero`. L'aperçu et l'envoi de test sont sur la page.
   Un email s'écrit en texte simple, et le service l'habille aux couleurs de l'app.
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

4. **Pour le push**, configure d'abord Firebase avec l'assistant, dans « Accès et réglages ».
   Chaque appareil se fait ensuite connaître de ton backend, qui appelle
   `registerDevice(user.id, { fid })`, et `unregisterDevice({ fid })` à la déconnexion. Le
   `fid` (*Firebase Installation ID*) arrive par `onRegistered`, après un appel à
   `register()`. Une app qui a encore un ancien token peut passer `{ token }`, que
   [Firebase a déprécié](https://firebase.google.com/docs/cloud-messaging/migrate/tokens-to-fids).

5. **Quand un utilisateur supprime son compte**, appelle `forgetUser(user.id)`. Ses appareils, ses
   adresses, ses choix et le contenu de ses messages sont effacés. Les envois restent comptés dans les
   statistiques, sous un nom qui ne mène plus à personne.

**Ouvrir la bonne page** quand la personne touche la notification : remplis « Page à ouvrir » dans
le message, par exemple `/commandes/{{numero}}`. L'adresse arrive dans `data.link` : une app
mobile ouvre l'écran correspondant, et sur le web, `firebase-messaging-sw.js` s'en charge.

**Vérifier ces appels avec TypeScript.** Un nom d'événement mal écrit, ou une variable oubliée, ne se
voit sinon qu'une fois l'app en service. Copie `client/notify-types.mjs` dans ton app, puis lance :

```bash
node --env-file=.env notify-types.mjs src/notify-events.d.ts
```

Le fichier créé décrit les messages du dashboard : garde-le dans Git, et relance la commande quand
un message change. Avec `--check`, elle ne modifie rien et échoue s'il n'est plus à jour, ce qui
sert dans la CI de ton app. Sans ce fichier, `notify` accepte tout.

**Un message pour plus tard**, comme le rappel d'un rendez-vous : ajoute `sendAt`, une date, à
l'appel de `notify`. S'il n'a plus lieu d'être, `cancelNotification(idempotencyKey)` l'annule tant
qu'il n'est pas parti.

**À plusieurs personnes à la fois** : `notifyMany` remplace une boucle d'appels, jusqu'à 1 000
personnes. `data` vaut pour toutes, et chacune peut le compléter.

```ts
await notifyMany({
  event: 'reunion.deplacee',
  idempotencyKey: `reunion${reunion.id}:${reunion.version}`,
  data: { titre: reunion.titre },
  recipients: participants.map((p) => ({ userId: p.id, email: p.email, data: { prenom: p.prenom } })),
});
```

Si une adresse est fausse, tout l'appel est refusé et rien ne part. Rejoué, il ne double rien.

**Joindre un fichier à l'email**, comme un devis en PDF : ajoute
`attachments: [{ filename: 'devis-12.pdf', content: buffer }]`. 10 fichiers et 5 Mo au plus en tout,
ou 2 Mo par Microsoft 365. Le service efface le fichier une fois l'email parti, et n'en garde que le
nom dans le journal. Pour un document sensible, un lien vers ton app reste plus sûr : il demande de
se connecter.

**Un message qui n'a d'intérêt qu'un moment**, comme un rappel « dans 15 minutes » : ajoute
`ttl: 900`, en secondes. Si une panne le retarde au-delà, il ne part plus, et un téléphone éteint
ne le reçoit pas en se rallumant.

**Les push d'un site web**, avec Next. Installe `firebase` et copie
`apps/demo-app/firebase-messaging-sw.js` dans `public/` : ce fichier affiche les
notifications, et ouvre leur page au clic.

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

**La cloche**, avec Next ou une autre app React : les messages reçus s'affichent dans l'app, avec le
nombre de ceux qui n'ont pas été lus. Coche « Afficher dans la cloche de l'app » dans les messages
voulus, copie `client/bell.tsx`, place `<Bell />` dans ton en-tête, et ajoute sa route :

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

La cloche ne dépend ni de SendGrid ni de Firebase. Elle n'a pas d'horaires, car elle ne dérange
personne, et marche aussi avec `DRY_RUN=true`. Elle garde les messages pendant
`CONTENT_RETENTION_DAYS`. Dans une app mobile, `getInbox` donne la même liste.

## Qui a accès à quoi

- **Une app** s'identifie par sa clé. Elle n'envoie que ses propres messages, à ses propres
  appareils. Sans clé valide, l'API répond 401. Seule l'empreinte de la clé est enregistrée.
- **Changer une clé sans coupure** : crée la nouvelle, déploie l'app avec, puis révoque
  l'ancienne. Le dernier appel de chaque clé est affiché, pour vérifier qu'elle ne sert plus.
- **Une personne** voit et change dans le dashboard ce que ses rôles permettent, et rien
  d'autre. Un rôle donne des droits sur une app, sur plusieurs, ou sur toutes, y compris les
  prochaines. Avec plusieurs rôles, les droits s'additionnent.

| Droit | Ce qu'il ouvre |
|---|---|
| Lire | Les statistiques, le journal, les messages et les réglages, sans aucun secret |
| Modifier | Les messages, les réglages, les clés d'accès et les push. Suspendre ou renvoyer des envois, traiter les alertes. Sur toutes les apps, il permet aussi d'en ajouter |
| Supprimer | Un message, une clé, ou l'app entière |
| Administration | Tout, plus la page « Administration », que personne d'autre ne voit : personnes, rôles, connexion, Microsoft 365 et historique |

**Donner un accès** : « Administration », « Inviter une personne ». Tu reçois un lien à lui
transmettre, qui sert une fois et expire après 7 jours. Elle choisit elle-même son mot de
passe : toi non plus, tu ne le connais pas. Mot de passe oublié : crée un nouveau lien depuis
sa page.

**Retirer un droit ou un accès** agit tout de suite, même sur une session ouverte. Un
administrateur ne peut pas se retirer lui-même ses droits, il en reste donc toujours un.
L'historique garde qui a changé quoi, et quand.

**Plus aucun administrateur ne peut se connecter ?** La commande `add-user <email>` crée un
administrateur, ou change le mot de passe d'un accès existant.

## Se connecter avec le compte de l'entreprise

Facultatif. Le dashboard peut accepter le compte Microsoft ou Google de l'entreprise, ou celui de tout
autre fournisseur OpenID Connect : plus de mot de passe à retenir, et la double authentification de
l'entreprise s'applique. Seules les personnes invitées entrent, avec les droits de leurs rôles.

1. **Règle-la dans le dashboard** : « Administration », « Connexion ». L'assistant te guide chez le
   fournisseur, te donne l'adresse de retour à y déclarer, et vérifie ce que tu colles. Le secret est
   chiffré en base : rien dans `.env`, et aucun redémarrage.
2. **Essaie** : tu te connectes avec ton propre compte, puis tu reviens dans l'assistant. La page de
   connexion ne change pour personne avant un essai réussi.
3. **Invite chaque personne à l'adresse de ce compte.** Elle n'a plus besoin du lien d'invitation.

Chez Microsoft, il faut le droit d'inscrire une application dans Entra. Garde-la séparée de celle qui
envoie les emails : chacune n'a que ses propres droits.

L'adresse ne sert qu'à la première connexion : la personne est ensuite reconnue à son identifiant chez
le fournisseur. Si son adresse passe un jour à quelqu'un d'autre, il n'hérite pas de son accès.

**Compte de l'entreprise ou compte local** : par défaut, la page de connexion laisse le choix. Un compte
local, c'est l'email et le mot de passe propres au dashboard.

**N'accepter que le compte de l'entreprise** : dernière étape de l'assistant. Plus aucun mot de passe ne marche. Il faut
d'abord être entré soi-même avec ce compte. S'il ne marche plus un jour, lance `allow-passwords`, puis
`add-user <email>` si tu n'as pas de mot de passe.

**Changer de fournisseur ou d'inscription** : dépose les nouveaux réglages. Les anciens servent jusqu'à
l'essai réussi. Ensuite, chacun est reconnu à son adresse à sa prochaine connexion, comme la première
fois.

**Donner les rôles par groupe** : même page, « Accès par groupe ». Les membres d'un groupe Entra
entrent sans invitation, avec le rôle choisi. Les groupes sont relus à chaque connexion : qui en sort
perd ce rôle en un jour au plus, et tout accès s'il n'en avait pas d'autre. Les rôles donnés à la main
ne bougent pas. Dans Entra, l'inscription du dashboard doit envoyer les groupes : « Configuration du
jeton », « Ajouter une revendication de groupes », « Groupes affectés à l'application », puis affecte ces
groupes à l'application. Pour un autre fournisseur, ils arrivent dans la revendication `groups`.
Google ne les envoie pas.

**Quand quelqu'un quitte l'entreprise**, il ne peut plus se connecter une fois son compte fermé, et sa
session dure un jour au plus. Retire aussi son accès, surtout s'il a gardé un mot de passe.

**Le secret client expire** chez Microsoft, au bout de deux ans au plus. Une alerte prévient 30 jours
avant. Colles-en un nouveau dans l'assistant, puis refais l'essai.

## Habiller les emails

« Accès et réglages », « Logo, couleur et pied de page » : ces choix valent pour tous les emails
de l'app écrits en texte simple. Dans ce mode, `**gras**` met en gras, `[texte](adresse)` fait un
lien, une ligne qui commence par `-` une liste, et par `#` un titre. Le bouton ouvre la page du
message.

- **L'adresse du site** complète les liens qui commencent par `/`. Donne-la avant d'ajouter un
  bouton vers une page de ton site.
- **Le logo** voyage dans chaque email, il s'affiche donc sans rien charger d'internet.
- **Un email écrit en HTML** part tel quel, sans cet habillage. Pour y mettre le logo, écris
  `<img src="cid:logo">`.
- Chaque email part aussi en version texte, écrite par le service : les messageries sans HTML
  l'affichent, et les filtres anti-spam l'attendent.

## Envoyer depuis une boîte Microsoft 365

Facultatif. Au lieu de passer par SendGrid, un email peut partir d'une vraie boîte de l'entreprise :
celle de la personne qui l'envoie depuis ton app, ou une adresse partagée comme `support@…`. Il reste
dans les éléments envoyés de cette boîte, et les réponses y arrivent.

1. **Relie le service à Microsoft** : dashboard, « Administration », « Microsoft 365 ». L'assistant te
   guide dans Microsoft Entra, prépare les commandes qui n'ouvrent au service que les boîtes choisies,
   et finit par un vrai email. Personne n'a de compte à relier : le service a sa propre identité.
   Il faut le droit d'inscrire une application dans Entra, et un compte administrateur d'Exchange.
2. **Ouvre des adresses à l'app**, dans « Accès et réglages » : une par une, ou `@entreprise.fr` pour
   tout un domaine. Seul un administrateur le peut, car l'app écrira en leur nom. Toute autre adresse
   est refusée, et une alerte le dit.
3. **Dans l'app**, donne l'adresse d'où écrire :

```ts
await notify({
  userId: client.id,
  email: client.email,
  from: session.user.email, // la personne connectée, ou une adresse partagée
  event: 'devis.envoye',
  idempotencyKey: `devis${devis.id}:envoye`,
});
```

**Prends cette adresse dans ta session, côté serveur.** Si elle vient du navigateur, chacun peut
écrire au nom d'un autre.

Pour que tous les emails d'une app partent de la même adresse partagée, `from` est inutile : choisis
« Depuis une boîte Microsoft 365 » dans l'expéditeur de ses emails.

| | SendGrid | Microsoft 365 |
|---|---|---|
| Rythme | Plus de 100 emails par seconde | [30 par minute et par boîte](https://learn.microsoft.com/en-us/defender-office-365/outbound-spam-sending-limits-troubleshoot). Les suivants attendent leur tour |
| Suivi | Livrés, ouverts, rejetés | Aucun. Un email rejeté revient dans la boîte qui l'a envoyé |
| Nom de l'expéditeur | Celui que tu écris | Celui que la boîte porte chez Microsoft |
| En cas de panne | Le serveur de secours prend le relais | Les 10 essais, sans secours |

SendGrid reste donc fait pour les envois en nombre, et Microsoft 365 pour ce qu'une personne enverrait
elle-même.

- **L'adresse est celle de connexion à Microsoft 365** (*user principal name*), en général la même que
  l'email. Quand elles diffèrent, donne la première : Microsoft montre au destinataire l'adresse
  principale de la boîte.
- **Les horaires s'appliquent aussi.** Quand quelqu'un clique sur « Envoyer », il s'attend à ce que ça
  parte : coche « Envoyer à toute heure » sur ce message.
- **N'ouvre que les boîtes utiles.** Si tu donnes au service le droit d'écrire depuis toutes, il
  s'ajoute à celui des boîtes choisies, et leur liste ne limite plus rien. La page « Microsoft 365 »
  signale ce cas.
- **Un droit donné chez Microsoft** met de 30 minutes à 2 heures à s'appliquer. Un essai refusé juste
  après les commandes ne veut pas dire qu'elles sont fausses.
- **Le secret client expire**, au bout de deux ans au plus. Une alerte prévient 30 jours avant. Colles-en
  un nouveau dans l'assistant : rien ne redémarre, et les envois ne s'arrêtent pas.

## Laisser chacun choisir

Un message part toujours, sauf si tu coches « Les personnes peuvent refuser ce message » sur sa
page. Coche-le pour une promotion ou un rappel, pas pour une confirmation de commande ou un code
de connexion. Chaque personne choisit alors message par message, et canal par canal :

- **depuis l'email** : un lien s'ajoute en bas, et les messageries affichent leur bouton « Se
  désinscrire ». Il ouvre une page à son nom, sans connexion ;
- **depuis ton app** : `getPreferences(user.id)` donne ses choix, et l'adresse de cette même page.
  `setPreference` en change un, si tu préfères les montrer dans tes propres réglages.

Un message refusé apparaît dans le journal, avec sa raison, et la réponse de `notify` le dit. Tout
cela est effacé par `forgetUser`.

**L'adresse de cette page** est celle du dashboard. S'il n'est ouvert qu'en interne, tes clients ne
peuvent pas l'ouvrir : donne un autre nom de domaine dans `public.host`, avec le chart Helm. Cette
adresse-là ne montre que la page des choix, et reçoit le suivi de SendGrid.

**Un email publicitaire à quelqu'un qui n'est pas client** demande en plus son accord avant le
premier envoi. Recueille-le dans ton app, et n'appelle `notify` qu'ensuite.

## Changer un message sans risque

**Revenir en arrière** : chaque enregistrement d'un message garde l'état d'avant, avec sa date et
son auteur, dans la limite de 50 par message. « Versions précédentes », en bas de sa page, permet
de reprendre l'un d'eux. Un message supprimé retrouve ses versions si tu le recrées sous le même
nom.

**Passer les messages d'accp en prod** : onglet « Messages », « Exporter ou importer ». Télécharge
le fichier en accp, puis importe-le sur la même page en prod. Tu vois d'abord ce qui est nouveau,
modifié ou identique, et tu choisis. L'adresse du site et l'adresse de réponse ne sont pas
copiées, car elles changent d'un environnement à l'autre.

## Garder la main sur les envois

**Les horaires.** Une app envoie ses emails et ses push entre 8 h et 18 h, tous les jours, dans le
fuseau de `TIMEZONE`. Un message demandé plus tard attend l'ouverture du lendemain, et la réponse
de `notify` dit quand il partira. À l'ouverture, une centaine d'emails partent par seconde et par
serveur. Les horaires de chaque app se changent dans « Accès et réglages ». Deux exceptions :

- **un message urgent**, comme un code de connexion ou un mot de passe oublié : coche « Envoyer à
  toute heure » sur sa page, sinon il n'arrive que le lendemain matin ;
- **un message précis** : « Envoyer maintenant », dans le journal.

Les alertes destinées à ton équipe partent toujours tout de suite.

**Une panne passagère** de SendGrid, de Microsoft ou de Firebase ne perd rien : le service fait jusqu'à 10 essais,
de plus en plus espacés, pendant 43 minutes environ. Un refus définitif, comme une adresse invalide,
passe tout de suite en échec. Si c'est le service lui-même qui ne répond pas, `notify` fait 3 essais
en quelques secondes, puis lève une erreur : à ton app de redemander ce message plus tard, avec la
même `idempotencyKey`.

**Une app ne retarde pas les autres.** Plus elle a de messages en attente, plus les suivants
passent tard : pendant un envoi de 50 000 emails, le code de connexion d'une autre app part
presque aussitôt.

**Regrouper ce qui se suit.** Dix commentaires en cinq minutes ne font qu'un message, « 10 nouveaux
commentaires », avec leur liste. Sur la page du message, coche « Regrouper ceux qui se suivent »,
puis choisis le temps d'attente et le titre. Le premier attend les suivants, et tous partent
ensemble. S'il reste seul, il part tel quel. Un email avec une pièce jointe, un message programmé
(`sendAt`) ou périssable (`ttl`) part toujours seul, et la cloche montre chaque message.

**Suspendre les envois** d'une app, dans « Accès et réglages » : elle continue d'en demander, le
service les accepte, et ils attendent. À la reprise, ils partent tous. Si c'était une erreur, tu
peux les abandonner.

**La limite de sécurité** protège d'une app qui s'emballe, à cause d'une boucle par exemple.
Au-delà de ce nombre de messages en une heure, ses envois sont suspendus et une alerte critique
part. Rien n'est refusé ni perdu : tu décides ensuite. Par défaut, il n'y a pas de limite.

**Renvoyer des échecs** une fois la cause corrigée : dans le journal, « Renvoyer » sur une ligne,
ou « Renvoyer tous ces échecs » quand le journal d'une app est filtré sur les échecs. C'est
possible tant que leur contenu n'est pas effacé, donc pendant `CONTENT_RETENTION_DAYS`.

## Être alerté

La page « Alertes » montre ce qui ne va pas, et prévient les bonnes personnes. Un problème qui
se répète ne fait qu'une alerte.

**Les niveaux**

| Niveau | Dans l'API | Sens |
|---|---|---|
| Info | `log` | À garder en trace, sans déranger |
| Avertissement | `warn` | À surveiller |
| Erreur | `error` | Quelque chose ne marche plus |
| Critique | `critical` | Plus rien ne marche |

**Ce que le service repère tout seul**

| Dans les envois et le service | Niveau |
|---|---|
| SendGrid refuse la clé du service, Microsoft son secret, ou Redis ne répond plus | Critique |
| Des messages attendent depuis 5 minutes et rien ne part | Critique |
| Les 5 derniers emails, ou les 5 derniers push, d'une app ont échoué | Critique |
| SendGrid ou Microsoft refuse une adresse d'envoi, ou Firebase refuse la clé d'une app | Erreur |
| 10 % d'échecs ou plus en 15 minutes, à partir de 5 échecs | Erreur |
| 10 emails rejetés ou plus en 24 heures, soit au moins 5 % | Avertissement, puis Erreur à 10 % |
| 3 emails ou plus signalés comme spam en 24 heures, soit au moins 0,3 % | Avertissement |
| SendGrid ne marche plus, les emails partent par le serveur de secours | Erreur |
| Des messages attendent depuis 15 minutes, mais d'autres partent encore | Avertissement |
| Une boîte Microsoft 365 a plus d'emails à envoyer que Microsoft n'en accepte | Avertissement |
| Le secret client de Microsoft 365 expire dans 30 jours ou moins | Avertissement, puis Erreur à 7 jours |
| Le serveur d'email de secours ne répond pas | Avertissement |
| La connexion avec le compte de l'entreprise ne marche plus | Erreur |
| Les envois d'une app sont suspendus depuis plus d'une heure, et des messages attendent | Avertissement |

| Dans ce que demande une app | Niveau |
|---|---|
| Elle dépasse sa limite de sécurité, ses envois sont suspendus | Critique |
| Elle demande un message que personne n'a écrit | Erreur |
| Elle veut écrire depuis une adresse qui ne lui est pas ouverte | Erreur |
| Ses demandes sont mal formées, donc refusées | Avertissement |
| Un message part avec un blanc, car elle ne donne pas une de ses variables | Avertissement |
| Elle demande 30 fois le même message pour la même personne en une heure | Avertissement |
| Elle envoie 3 fois plus que dans son heure la plus chargée du mois, à partir de 500 messages | Avertissement |
| Elle se tait depuis 3 heures, à un moment où elle demande des envois chaque semaine | Avertissement |

Ces alertes se ferment toutes seules une fois le problème réglé, ou quand il ne revient plus
pendant un jour, une semaine pour une erreur.

**Ce qu'une app signale**, avec les mêmes fonctions que `notify` :

```ts
import { raiseAlert, resolveAlert } from '@/lib/notify';

raiseAlert({
  level: 'error',
  key: 'paiement', // le même à chaque fois que ce problème revient
  title: 'Les paiements échouent',
  detail: String(error),
}).catch((e) => logger.error(e));

resolveAlert('paiement'); // quand tout est rentré dans l'ordre
```

N'y mets ni nom ni adresse d'utilisateur : une alerte part dans des boîtes mail et des salons, et
`forgetUser` ne l'efface pas.

Un script ou une tâche planifiée peut faire de même : crée-lui une app pour avoir une clé, puis

```bash
curl "$NOTIFY_URL/alerts" -H "X-Api-Key: $NOTIFY_API_KEY" -H 'Content-Type: application/json' \
  -d '{ "level": "critical", "title": "La sauvegarde a échoué" }'
```

**Qui est prévenu** : l'onglet « Qui prévenir » contient des règles. Chacune dit à partir de
quel niveau, sur quelles apps, quels rôles, quelles personnes ou quels salons, tout de suite ou
seulement si personne n'a pris l'alerte en charge, et à quel rythme relancer. Une personne ne
reçoit que les alertes des apps qu'elle peut lire, et celles du service si elle peut les lire
toutes. Au départ, une seule règle : les erreurs, pour les administrateurs.

**Comment** : l'onglet « Moyens d'alerte »

- **Email** : choisis l'expéditeur. Sans lui, aucun email d'alerte ne part.
- **Push** : chacun ajoute ses ordinateurs et ses téléphones dans « Votre compte », en cliquant
  sur son email en haut à droite. Sur iPhone, il faut d'abord ajouter le dashboard à l'écran
  d'accueil. Ces push ne passent pas par Firebase, et demandent que le dashboard soit en https.
- **Teams, Slack ou webhook** : colle l'adresse que l'outil te donne. Un webhook reçoit en
  `POST` un JSON `{ alerts: [{ id, event, app, level, title, detail, count, openedAt, resolvedAt,
  resolvedBy, url }] }`, où `event` vaut `opened`, `raised`, `reminder` ou `resolved`.

Prévois deux moyens différents pour les alertes graves : si SendGrid tombe et que tu n'as pas de
serveur de secours, un email d'alerte ne part pas non plus. Une même destination reçoit un message
par minute au plus, qui réunit toutes les alertes de cette minute.

**Et si le service lui-même s'arrête ?** Il ne peut pas te le dire. Mets dans `HEARTBEAT_URL`
l'adresse d'une surveillance extérieure de type « push » ou « heartbeat », comme en proposent
Uptime Kuma ou Healthchecks. Le service l'appelle chaque minute tant qu'il va bien, et c'est elle
qui te prévient quand l'appel ne vient plus.

## Certificats et clés

| Quoi | Combien | Où | Expire |
|---|---|---|---|
| Clé d'accès au service | une ou plusieurs par app | Dashboard, « Accès et réglages » | Non, elle se révoque |
| Clé SendGrid | une pour tout le service | Variable `SENDGRID_API_KEY` | Non |
| Serveur d'email de secours | un pour tout le service | Variable `SMTP_URL` | Selon ce serveur |
| Secret client Microsoft 365 | un pour tout le service | Assistant du dashboard | Au bout de 2 ans au plus, une alerte prévient |
| Secret de la connexion avec le compte de l'entreprise | un pour tout le service | Assistant du dashboard | Au bout de 2 ans au plus chez Microsoft, une alerte prévient |
| Domaine d'envoi des emails (SPF, DKIM) | un par domaine | DNS du domaine, authentifié dans SendGrid | Non |
| Clé Firebase (`.json`) | une par projet Firebase | Assistant du dashboard | Non |
| Clé Web Push, pour le navigateur | une par projet Firebase | Console Firebase, puis sa partie publique dans l'assistant | Non |
| Clé de chiffrement de ce qui est déposé dans le dashboard | une pour tout le service | Variable `ENCRYPTION_KEY` | Non |
| Clé Web Push des alertes | une pour tout le service | Créée toute seule, chiffrée en base | Non |
| Clé APNs (`.p8`), pour l'iPhone | une pour toutes tes apps, ou une par app | Console Firebase, sous chaque app iPhone, pas ici | Non |
| Certificat HTTPS | un par adresse web | Créé par cert-manager | Renouvelé tout seul |

**Emails.** Dans SendGrid, crée une clé limitée à « Mail Send », puis authentifie le domaine
de chaque expéditeur (Settings, Sender Authentication) : il donne les enregistrements DNS à
ajouter. Les statistiques SendGrid se filtrent par app, grâce à la catégorie du même nom.

**Un secours pour les emails.** Si SendGrid tombe, ou refuse la clé, les emails peuvent partir par un
autre serveur : mets son adresse dans `SMTP_URL`, par exemple
`smtps://utilisateur:motdepasse@smtp.exemple.fr`. Les caractères spéciaux du mot de passe s'y
écrivent encodés, comme `%40` pour `@`. Ce serveur doit avoir le droit d'envoyer pour les domaines
de tes expéditeurs (SPF, DKIM), sinon ces emails finissent en indésirables.

Le service passe par lui dès la première panne, réessaie SendGrid chaque minute, et ouvre une
alerte. Il se connecte aussi à ce serveur une fois par heure, pour te prévenir s'il ne répond plus.
Les alertes par email en profitent aussi. Ces envois n'ont pas de suivi : ni livrés, ni ouverts.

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
qu'en interne, prends celle de `public.host`.

L'ouverture se mesure avec un pixel invisible, et le service garde l'heure d'ouverture de
chaque email. D'après la [FAQ de la CNIL](https://cnil.fr/fr/faq-recommandation-pixels-courriers-electroniques),
il faut pour cela le consentement du destinataire. Sans ce consentement, vérifie dans
SendGrid (Settings, Tracking) que « Open Tracking » est désactivé, car il peut l'être ou non
selon le compte. La ligne « Ouverts » du dashboard disparaît alors.

**Ajouter le push à une app.** Dans « Accès et réglages », « Configurer les push » ouvre un
assistant. À partir de la clé Firebase, il :

- vérifie cette clé auprès de Google, la chiffre, et s'en sert dès le push suivant, sans
  redémarrage ;
- enregistre l'app dans Firebase pour le navigateur, Android et l'iPhone, et te donne
  `google-services.json` et `GoogleService-Info.plist` à mettre dans le code ;
- ouvre la bonne page pour les deux réglages que Google et Apple réservent à leur site : la
  clé Web Push, et la clé `.p8` à importer sous chaque app iPhone. Prends une `.p8` qui
  couvre la production ;
- envoie un push d'essai à ton navigateur, et suit son trajet jusqu'à la réception.

Tu peux le rouvrir à tout moment : il reprend où tu en étais, et ne crée rien en double.

**Un projet Firebase par app, ou un seul ?** L'assistant sait reprendre celui d'une autre app.
Google [conseille un projet par app](https://firebase.google.com/docs/projects/dev-workflows/general-best-practices),
surtout si tu te sers aussi de ses statistiques, de ses comptes ou de sa base. Pour les push
seuls, partager un projet évite de refaire les réglages.

**Remplacer une clé Firebase** : rouvre l'assistant, « Changer de clé ou de projet », et dépose
la nouvelle. Supprime ensuite l'ancienne dans Google Cloud (IAM, Comptes de service, Clés). Le
dashboard affiche le début de l'identifiant de celle en place.

**Limiter une clé Firebase.** Celle de la console donne accès à tout le projet Firebase. Une
fois l'assistant terminé, tu peux la remplacer par celle d'un compte de service qui a pour
seul rôle `roles/firebasecloudmessaging.admin`. Elle envoie les push, mais n'ajoute plus de
types d'appareils.

**`ENCRYPTION_KEY`** chiffre tout ce qui est déposé dans le dashboard. Crée-la avec
`openssl rand -base64 32` et garde-la dans ton gestionnaire de mots de passe : sans elle, une
sauvegarde de la base ne rend pas ces secrets. Docker Compose en contient une de test, à remplacer
dans `.env`.

**En changer**, si elle a fuité ou par précaution, sans rien redéposer :

1. Mets l'ancienne dans `ENCRYPTION_KEY_OLD` et la nouvelle dans `ENCRYPTION_KEY`, puis redémarre
   l'API (`./helm/secrets.sh`, puis un redémarrage, sur Kubernetes).
2. Cinq minutes plus tard, le service rechiffre tout. Une alerte de niveau « Info » dit que c'est
   fait. Pour ne pas attendre : `node dist/cli.js rekey`.
3. Retire `ENCRYPTION_KEY_OLD` et redémarre.

Si l'ancienne clé a fuité avec une copie de la base, change aussi les secrets eux-mêmes.

Tu peux aussi garder tes clés en fichiers : `secrets/<app>.json` en local,
`env/<environnement>/firebase/<app>.json` pour l'accp et la prod. Une clé déposée dans le
dashboard passe avant.

**Savoir si une clé pose problème** : le dashboard affiche le projet Firebase relié à
chaque app et la cause des échecs, par exemple « compte de service Firebase révoqué ou
supprimé » ou le message renvoyé par SendGrid.

Ne mets jamais ces fichiers dans Git : `.env`, `secrets/` et `env/` y sont déjà ignorés.

## Lire les KPI

- **Périodes** : temps réel (les 60 dernières minutes), aujourd'hui, 7, 30 ou 90 jours, ou
  des dates au choix, jusqu'à un an. Les jours sont ceux du fuseau `TIMEZONE`.
- **Mise à jour** : toutes les 3 secondes en temps réel, 10 secondes pour aujourd'hui, une
  minute pour les autres périodes en cours. Elle s'arrête quand l'onglet est masqué. Sur un très
  gros volume, les chiffres d'une longue période servent à tous ceux qui les regardent, pendant une
  minute au plus. L'heure affichée est celle où ils ont été lus.
- **Évolution** : par rapport à la même durée juste avant. Aujourd'hui à 15 h se compare à
  hier jusqu'à 15 h.
- **Cloche** : comptée à part, avec la part de messages lus. Rien n'est envoyé, elle n'entre donc
  ni dans les messages envoyés, ni dans les délais.
- **Taux de réussite** : messages partis, sur ceux partis ou en échec. Un push sans
  appareil n'est pas un échec, il est compté à part.
- **Emails livrés** : part des livrés parmi ceux dont SendGrid a donné des nouvelles. Ceux partis de
  Microsoft 365 ou du serveur de secours n'en ont pas, et se comptent à part. Les ouvertures
  déclenchées par Apple Mail, sans lecture réelle, sont ignorées.
- **Délai d'envoi** : entre l'appel de l'app et le départ du message. Pour un message programmé,
  retenu par les horaires ou renvoyé après un échec, il se compte depuis cette date.
- **Journal** : chaque envoi, avec son état et son erreur, à retrouver par utilisateur ou par
  adresse email, celle qui reçoit comme celle qui envoie. Les adresses sont effacées après `CONTENT_RETENTION_DAYS`. Le contenu n'est
  jamais affiché, il peut contenir un code ou un lien personnel.

## Suivre le service dans Grafana

Le dashboard suit les messages. Si ton équipe surveille déjà ses serveurs avec Prometheus et Grafana,
l'API leur donne aussi ses mesures : envois, échecs, délais, file d'attente, alertes ouvertes et
mémoire.

- **Kubernetes** : `metrics.enabled: true` dans les valeurs du chart. Prometheus trouve les pods
  par leurs annotations, ou par un `PodMonitor` avec `metrics.podMonitor: true`.
- **Ailleurs** : `METRICS_PORT=9464`, puis `http://<api>:9464/metrics`.
- **Le tableau** : dans Grafana, « Import », et le fichier [docs/grafana.json](docs/grafana.json).

Ce port n'a pas de mot de passe et n'est jamais exposé par le chart : ne l'ouvre pas sur internet. Il
donne le nom des apps, jamais celui d'une personne.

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
`ENCRYPTION_KEY` déjà en service, sauf si l'ancienne est dans `ENCRYPTION_KEY_OLD`.

Si tes images sont privées, crée aussi un secret pour les lire et mets son nom dans
`image.pullSecret` :

```bash
kubectl -n notify-accp create secret docker-registry ghcr --docker-server=ghcr.io \
  --docker-username=<compte> --docker-password=<token avec read:packages>
```

**3. Dans `helm/notify/values-accp.yaml` et `values-prod.yaml`** : `dashboard.host`,
l'adresse du dashboard. Si une app tourne hors du cluster, remplis aussi `api.host`. Si le
dashboard n'est ouvert qu'en interne, remplis `public.host`.

**Faut-il ouvrir le service sur internet ?** Pas pour envoyer. Des apps du même cluster appellent
`http://notify-api.<namespace>:3100`, et l'API n'a aucune adresse publique tant que `api.host` est
vide. Le reste dépend de ce que tu utilises :

| Pour | Il faut |
|---|---|
| Envoyer des emails et des push | Une sortie vers internet : SendGrid, Google, Microsoft. Aucune entrée |
| Ouvrir le dashboard | Une adresse que tes collègues joignent, même interne ou par VPN |
| Se connecter avec le compte de l'entreprise | Rien de plus : c'est le navigateur qui fait l'aller-retour |
| Savoir si un email est livré, ouvert ou rejeté | `public.host`, que SendGrid doit joindre |
| Le lien « Se désinscrire » dans les emails | `public.host`, que tes clients doivent joindre |

Avec un dashboard interne, le `ClusterIssuer` doit savoir délivrer un certificat sans que Let's Encrypt
joigne cette adresse : une validation par DNS (DNS-01), ou l'autorité de certification de l'entreprise.

**4. Dans GitHub**, onglet Settings du dépôt

| Où | Nom | Valeur |
|---|---|---|
| Environments | `accp` et `prod` | À créer |
| Secret de chaque environnement | `KUBECONFIG` | Contenu de `env/<environnement>/kubeconfig` |
| Variable du dépôt | `DEPLOY` | `true` |

L'API du cluster doit être joignable depuis les serveurs de GitHub. Sinon, utilise un
runner auto-hébergé.

**5. Déployer**

- **En accp** : fusionne dans `master`. GitHub teste, publie les images et déploie.
- **En prod** : onglet Actions, « Déploiement », « Run workflow », environnement `prod`. C'est
  le dernier commit de `master` qui part : vérifie d'abord qu'il est validé en accp.

Si une version ne démarre pas, le job échoue et l'ancienne continue de répondre.

Crée enfin ton accès au dashboard, celui du premier administrateur. Les autres personnes
s'invitent depuis le dashboard :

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

Les sections sont séparées par un filet, sans cadre : ce qui est arrondi se touche. Sur la vue
d'ensemble et la page d'une app, « Le trajet des messages » (`components/route-map.tsx`) montre
par où passent les emails et les push, et ce qu'ils deviennent.

La page Confluence ne contient pas de logo : le nom écrit en haut de la barre latérale
(`apps/web/components/app-shell.tsx`) est l'endroit où le mettre.

La mise en page suit le découpage de `@si-dvgroup/layout` (barre latérale, barre du haut,
page), sans utiliser ces packages : ils sont privés et demandent un jeton GitHub.

## Référence

| Route | Rôle |
|---|---|
| `POST /notify` | `{ userId, event, idempotencyKey, email?, data?, ttl?, sendAt?, from?, attachments? }` : un envoi par canal activé dans le message |
| `POST /notify/batch` | La même chose avec `recipients: [{ userId, email?, data? }]` au lieu de `userId` et `email` |
| `GET /events` | Les messages de l'app, leurs canaux et leurs variables, pour `client/notify-types.mjs` |
| `DELETE /notify` | `{ idempotencyKey }` : annule ce message s'il n'est pas encore parti |
| `POST /devices` | `{ userId, fid }` : enregistre un appareil |
| `DELETE /devices` | `{ fid }` : le retire, à la déconnexion |
| `GET /inbox?userId=` | La cloche de cette personne, 20 messages à la fois. `before` donne la suite |
| `POST /inbox/read` | `{ userId, ids? }` : marque ces messages comme lus, ou tous |
| `GET /preferences?userId=` | Les messages que cette personne peut refuser, ses choix, et la page où elle les change |
| `PUT /preferences` | `{ userId, event, channel, accepted }` : change un de ces choix |
| `GET /devices/config` | Les réglages Firebase à donner au navigateur, pour qu'il s'inscrive |
| `DELETE /users` | `{ userId }` : efface tout ce qui mène à cet utilisateur |
| `POST /alerts` | `{ level, title, detail?, key? }` : signale un problème de l'app |
| `POST /alerts/resolve` | `{ key }` : annonce qu'il est réglé |
| `POST /webhooks/sendgrid` | Réservée à SendGrid, qui signe ses appels |

L'en-tête `X-Api-Key` identifie l'app. Les routes `/admin` et `/public` servent au dashboard et
ne sont jamais exposées par le chart Helm.

| Variable de l'API | Rôle | Défaut |
|---|---|---|
| `DATABASE_URL`, `REDIS_URL` | Connexions | obligatoires |
| `SENDGRID_API_KEY` | Envoi des emails | |
| `SENDGRID_API_URL` | `https://api.eu.sendgrid.com` pour un sous-compte UE | `https://api.sendgrid.com` |
| `SMTP_URL` | Serveur d'email de secours, si SendGrid tombe | |
| `SENDGRID_WEBHOOK_KEY` | Clé publique du webhook, pour suivre les emails | |
| `DRY_RUN` | `true` : rien n'est envoyé | `false` |
| `ENCRYPTION_KEY` | Chiffre ce qui est déposé dans le dashboard : clés Firebase, secrets de Microsoft 365 et de la connexion d'entreprise, et salons d'alerte | |
| `ENCRYPTION_KEY_OLD` | L'ancienne, le temps d'en changer | |
| `METRICS_PORT` | Port des mesures pour Prometheus. Vide : aucune | |
| `PUBLIC_URL` | Adresse des pages ouvertes à tous, pour les liens de désinscription | celle du dashboard, avec Helm et Docker Compose |
| `HEARTBEAT_URL` | Appelée chaque minute tant que le service va bien | |
| `FCM_DIR` | Dossier des clés Firebase en fichiers | `./secrets` |
| `TIMEZONE` | Fuseau des statistiques et des dates | `Europe/Paris` |
| `CONTENT_RETENTION_DAYS` | Ensuite, le contenu des messages est effacé. Les stats restent. | `30` |

Le dashboard a deux variables : `API_URL`, l'API qu'il appelle, et `NOTIFY_URL`, l'adresse
qu'il affiche aux apps avec leur clé.

**Changer la base** : ajoute un fichier dans `apps/api/migrations/`. Il est appliqué au
démarrage, pendant que l'ancienne version tourne encore : ajoute des colonnes avant
d'en supprimer.
