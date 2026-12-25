export const ENTRA_URL = 'https://entra.microsoft.com';

/** Le groupe d'Exchange qui réunit les boîtes ouvertes au service. */
export const GROUP = 'notifications-boites';

/** Des adresses saisies à la main, une par ligne ou séparées par des virgules. */
export const readList = (text: string) => text.split(/[\s,;]+/).filter(Boolean);

/** À remplacer dans les commandes, si Microsoft n'a pas donné l'identifiant. */
export const OBJECT_ID = 'ID-D-OBJET';

// Ce qui part dans une ligne de commande : rien qui puisse y être lu autrement.
const PLAIN = /^[a-z0-9._%+'-]+@[a-z0-9.-]+$/i;
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

interface Service {
  clientId: string;
  /** null si Microsoft ne l'a pas donné. */
  objectId: string | null;
}

/** N'ouvre au service que ces boîtes. À coller dans PowerShell. */
export function exchangeCommands({ clientId, objectId }: Service, addresses: string[]): string {
  const mailboxes = addresses.filter((address) => PLAIN.test(address));
  const [first = 'support@entreprise.fr'] = mailboxes;
  const members = (mailboxes.length ? mailboxes : [first]).map(quote).join(', ');
  const service = quote(clientId);
  return `# La première fois : Install-Module ExchangeOnlineManagement
Connect-ExchangeOnline

# Les boîtes ouvertes au service : les membres de ce groupe, et aucune autre
$groupe = New-DistributionGroup -Name '${GROUP}' -Type Security -Members ${members}
New-ManagementScope -Name '${GROUP}' -RecipientRestrictionFilter "MemberOfGroup -eq '$($groupe.DistinguishedName)'"

# Le service peut écrire depuis ces boîtes, sans pouvoir les lire
New-ServicePrincipal -AppId ${service} -ObjectId ${quote(objectId ?? OBJECT_ID)} -DisplayName 'Notifications'
New-ManagementRoleAssignment -App ${service} -Role 'Application Mail.Send' -CustomResourceScope '${GROUP}'

# Le groupe n'a pas à figurer dans le carnet d'adresses
Set-DistributionGroup '${GROUP}' -HiddenFromAddressListsEnabled $true

# Pour vérifier : la colonne InScope indique True
Test-ServicePrincipalAuthorization -Identity ${service} -Resource ${quote(first)}`;
}

/** Les jours qui restent à un secret. Zéro ou moins : il a expiré. */
export function daysLeft(expiresOn: string, timezone: string, now = new Date()): number {
  const today = new Intl.DateTimeFormat('fr-CA', { timeZone: timezone }).format(now);
  return Math.round((Date.parse(expiresOn) - Date.parse(today)) / 86_400_000);
}

/** « 12 juin 2027 » */
export const formatDay = (date: string) =>
  new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(date));
