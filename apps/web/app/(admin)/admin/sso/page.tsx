import { Fact, SecretLife } from '@/components/facts';
import { Panel } from '@/components/page';
import { getRoles, getSession, getSso, getTwoFactor } from '@/lib/api';
import { formatDateTime, plural } from '@/lib/format';
import { callbackUrl } from '@/lib/sso';
import { providerOf, readOutcome } from '@/lib/sso-providers';
import type { SsoLink } from '@/lib/types';
import { DiscardDraft } from './discard-draft';
import { GroupsForm } from './groups-form';
import { RemoveSso } from './remove-sso';
import { SsoAssistant } from './sso-assistant';
import { TwoFactorPolicyForm } from './two-factor-policy';

export default async function SsoPage({ searchParams }: PageProps<'/admin/sso'>) {
  const [sso, twoFactor, roles, { email, timezone }, callback, { essai }] = await Promise.all([
    getSso(),
    getTwoFactor(),
    getRoles(),
    getSession(),
    callbackUrl(),
    searchParams,
  ]);
  const { live, draft, canSave, me, withoutPassword } = sso;

  return (
    <>
      <Panel
        title="Compte de l'entreprise"
        description={
          live
            ? undefined
            : "Vos collègues peuvent entrer avec leur compte Microsoft ou Google, sans mot de passe de plus à retenir. Seules les personnes invitées entrent, avec les droits de leurs rôles."
        }
      >
        {live && <Settings link={live} timezone={timezone} />}
        {draft && (
          <div className="notice">
            <p>
              {live
                ? `De nouveaux réglages (${draft.name}) attendent un essai. D'ici là, les anciens servent toujours.`
                : `Les réglages de ${draft.name} attendent un essai. D'ici là, la page de connexion ne change pas.`}
            </p>
            <DiscardDraft />
          </div>
        )}
        {canSave ? (
          <SsoAssistant sso={sso} email={email} callback={callback} outcome={readOutcome(essai)} />
        ) : (
          <p>
            Pour régler cette connexion ici, ajoutez d&apos;abord la variable{' '}
            <code>ENCRYPTION_KEY</code> à l&apos;API, comme expliqué dans le README.
          </p>
        )}
      </Panel>

      {live && (
        <Panel title="Accès par groupe" description={GROUPS_HELP[providerOf(live)]}>
          {providerOf(live) !== 'google' && (
            <GroupsForm
              groups={sso.groups}
              roles={roles}
              microsoft={providerOf(live) === 'microsoft'}
            />
          )}
        </Panel>
      )}

      {!live?.required && (
        <Panel
          title="Double authentification des comptes locaux"
          description={
            twoFactor.available
              ? `Un code du téléphone, en plus du mot de passe. Activée par ${twoFactor.enabled} sur ${plural(twoFactor.accounts, 'compte local', 'comptes locaux')}. Avec le compte de l'entreprise, c'est elle qui décide.`
              : "Elle a besoin de la variable ENCRYPTION_KEY dans l'API, comme expliqué dans le README."
          }
        >
          {twoFactor.available && <TwoFactorPolicyForm policy={twoFactor.policy} />}
        </Panel>
      )}

      {live && (
        <Panel
          title="Retirer cette connexion"
          description="Le dashboard ne s'ouvrira plus qu'avec un mot de passe. Les sessions ouvertes le restent."
        >
          {me.password ? (
            <RemoveSso name={live.name} withoutPassword={withoutPassword} />
          ) : (
            <p>
              Vous n&apos;avez pas de mot de passe : vous ne pourriez plus entrer. Demandez à un
              administrateur qui en a un.
            </p>
          )}
        </Panel>
      )}
    </>
  );
}

const EVERY_LOGIN =
  "Les membres d'un groupe entrent sans invitation, avec son rôle. Il est relu à chaque connexion : qui quitte le groupe perd ce rôle en un jour au plus.";

const GROUPS_HELP = {
  microsoft: `${EVERY_LOGIN} Dans Entra, l'inscription doit envoyer les groupes : Configuration du jeton, Ajouter une revendication de groupes, puis Groupes affectés à l'application.`,
  google:
    "Google n'envoie pas les groupes lors de la connexion. Donnez les rôles depuis la page de chaque personne.",
  other: `${EVERY_LOGIN} Votre fournisseur doit les envoyer dans la revendication groups du jeton.`,
};

function Settings({ link, timezone }: { link: SsoLink; timezone: string }) {
  return (
    <dl className="facts">
      <Fact name="Fournisseur">
        {link.name}
        <p>{link.issuer}</p>
      </Fact>
      <Fact name="Identifiant du client">
        <code>{link.clientId}</code>
      </Fact>
      <Fact name="Secret client">
        {link.expiresOn ? (
          <SecretLife expiresOn={link.expiresOn} timezone={timezone} />
        ) : (
          "Sans date d'expiration"
        )}
        <p>
          Déposé le {formatDateTime(link.savedAt, timezone)} par {link.savedBy}.
        </p>
      </Fact>
      <Fact name="Mots de passe">
        {link.required ? `Désactivés : seul ${link.name} ouvre le dashboard` : 'Acceptés aussi'}
      </Fact>
      <Fact name="Dernier essai réussi">
        {link.testedAt ? formatDateTime(link.testedAt, timezone) : 'Aucun'}
      </Fact>
    </dl>
  );
}
