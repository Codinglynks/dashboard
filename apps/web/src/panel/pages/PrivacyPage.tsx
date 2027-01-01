/**
 * Politique de confidentialité : page publique (accessible sans connexion), habillée comme la page de
 * connexion d'EDP. Le texte décrit ce que le code de Panel fait réellement des données.
 */
import { Link } from 'react-router-dom';
import { useAuthConfig } from '../auth/LoginPage';
import PanelLogoFullWidth from '../../vendor/edp/components/graphics/PanelLogoFullWidth';
import './privacy.css';

const TURNSTILE_PRIVACY = 'https://www.cloudflare.com/turnstile-privacy-policy/';

export function PrivacyPage() {
  const contact = useAuthConfig()?.contactEmail ?? null;
  const contactLink = contact ? <a href={`mailto:${contact}`}>{contact}</a> : null;
  return (
    <div id="privacy">
      <Link to="/">
        <PanelLogoFullWidth className="privacy-logo" alt="Logo Panel" />
      </Link>
      <main className="privacy-box">
        <h1>Politique de confidentialité</h1>
        <p className="privacy-updated">
          Dernière mise à jour : 1<sup>er</sup> janvier 2027
        </p>

        <p>
          Panel est un tableau de bord personnel qui regroupe vos tâches, votre agenda Google, vos
          mails Gmail et vos devoirs et notes École Directe ou Pronote. L&apos;accès se fait
          uniquement sur invitation. Cette page explique quelles données sont traitées, pourquoi, et
          comment les contrôler.
        </p>
        <p>
          <strong>
            En utilisant Panel, vous acceptez la présente politique de confidentialité.
          </strong>{' '}
          Si vous n&apos;en acceptez pas les termes, n&apos;utilisez pas le service.
        </p>

        <h2>L&apos;essentiel</h2>
        <ul>
          <li>
            <strong>Aucune donnée sensible n&apos;est journalisée.</strong> Vos notes, devoirs,
            messages, emploi du temps, mails, mots de passe et jetons n&apos;apparaissent dans aucun
            journal, ni sur Panel, ni sur le relais École Directe.
          </li>
          <li>
            <strong>Vos données sont chiffrées sur le stockage.</strong> Vos données scolaires, vos
            identifiants et vos jetons de connexion sont chiffrés par Panel lui-même (AES-256) avant
            d&apos;être enregistrés ; la base de données est en plus chiffrée sur les disques de
            l&apos;hébergeur.
          </li>
          <li>
            <strong>Personne ne consulte vos données.</strong> L&apos;interface
            d&apos;administration n&apos;affiche ni vos données scolaires, ni vos tâches, ni vos
            mails. L&apos;administrateur y voit seulement de quoi gérer les comptes : votre nom, vos
            méthodes de connexion (nom d&apos;utilisateur, adresse e-mail Google, nom École
            Directe), votre dernière visite et les journaux de sécurité.
          </li>
          <li>
            <strong>Votre mot de passe vous appartient.</strong> Il n&apos;est conservé que sous
            forme de hash : personne, pas même l&apos;administrateur, ne peut le lire. Si vous
            l&apos;oubliez, l&apos;administrateur peut générer un lien de réinitialisation, mais
            uniquement à votre demande ; il ne choisit ni ne voit jamais votre nouveau mot de passe.
          </li>
          <li>
            <strong>Un relais pour École Directe.</strong> Les échanges avec École Directe passent
            par un relais hébergé chez Netlify, aux États-Unis. Il les transmet sans les enregistrer
            et ne journalise aucune information vous concernant.
          </li>
        </ul>

        <h2>Qui est responsable de vos données ?</h2>
        <p>
          Panel est hébergé par la personne qui administre cette instance (« l&apos;administrateur
          »). C&apos;est elle, et non l&apos;éditeur du logiciel, qui est responsable du traitement
          de vos données. Pour toute question ou demande, adressez-vous à elle directement
          {contactLink ? <> : {contactLink}</> : null}.
        </p>

        <h2>Données traitées</h2>
        <ul>
          <li>
            <strong>Compte Panel</strong> : nom d&apos;utilisateur, nom affiché, mot de passe
            (conservé uniquement sous forme de hash), secret de double authentification s&apos;il
            est activé, photo de profil si vous en ajoutez une. Pour les administrateurs, nom et clé
            publique de leurs appareils de confiance : votre empreinte et le code de votre téléphone
            ne sont jamais transmis.
          </li>
          <li>
            <strong>Tâches et réglages</strong> : vos tâches (titre, description, échéance, durée
            estimée), vos plans de révision (matière et date du contrôle, séances), vos préférences
            d&apos;affichage et l&apos;avancement de l&apos;assistant de première connexion.
          </li>
          <li>
            <strong>École Directe</strong> : après liaison, vos devoirs, notes, emploi du temps, vie
            scolaire, messages et la liste de vos documents sont lus auprès d&apos;École Directe
            quand vous les consultez ; les dernières réponses sont gardées en cache, chiffrées,
            pendant 7 jours au plus. Le contenu des messages et les fichiers ne sont pas conservés
            sur le serveur. Vos dernières notes sont aussi enregistrées, chiffrées, à chaque
            synchronisation, ainsi que le numéro et l&apos;échéance de vos devoirs à venir, pour
            reconnaître les nouveaux. Vos objectifs de moyenne le sont aussi. Des jetons de session
            sont conservés, chiffrés. Tout est supprimé quand vous détachez École Directe. Votre mot
            de passe École Directe n&apos;est enregistré que si vous cochez « Enregistrer le mot de
            passe » en liant votre compte, après un avertissement : il est alors chiffré et sert
            uniquement à vous reconnecter automatiquement. L&apos;administrateur ne le consulte pas
            et n&apos;y accède pas : il est seulement enregistré. Vous pouvez l&apos;oublier à tout
            moment dans les paramètres ; il est aussi effacé si École Directe le refuse.
          </li>
          <li>
            <strong>Pronote</strong> : uniquement si vous rattachez votre espace Pronote, ce qui est
            facultatif. Votre mot de passe Pronote est transmis à Pronote au moment du rattachement
            et <strong>n&apos;est jamais enregistré</strong> ; le QR code de l&apos;application
            mobile Pronote, si vous l&apos;utilisez à la place, ne l&apos;est pas non plus. Panel
            conserve, chiffrés, l&apos;adresse de votre espace, votre identifiant Pronote, le nom
            des élèves du compte et le jeton de reconnexion délivré par Pronote, renouvelé à chaque
            connexion. Vos devoirs, notes, emploi du temps, vie scolaire et messages sont lus auprès
            de Pronote quand vous les consultez ; les dernières réponses sont gardées en cache,
            chiffrées, pendant 7 jours au plus. Vos objectifs de moyenne sont enregistrés, chiffrés.
            Une évaluation sans devoir cochée « Effectué » est retenue dans Panel, sans être envoyée
            à Pronote. Tout est supprimé quand vous détachez Pronote.
          </li>
          <li>
            <strong>Google</strong> : si vous le connectez, votre adresse e-mail et votre
            identifiant Google, ainsi que des jetons d&apos;accès chiffrés. Pour Gmail, seuls
            l&apos;expéditeur, le destinataire, l&apos;objet, la date, l&apos;état lu/non lu, les
            libellés et la présence de pièces jointes sont mémorisés ; le contenu d&apos;un mail est
            chargé à l&apos;ouverture et n&apos;est jamais stocké. Ses premières lignes sont lues
            par Panel pour repérer les mails qui attendent une réponse, sans être enregistrées. Ses
            images distantes sont lues par Panel à votre place : l&apos;expéditeur ne voit pas votre
            adresse IP, mais peut savoir que le mail a été ouvert. Votre agenda est lu pour calculer
            vos créneaux libres, repérer vos cours annulés et suivre les séances de révision que
            vous y déplacez ou supprimez. Il est modifié seulement à votre demande : planifier une
            tâche, valider ou changer un plan de révision, déplacer un événement ou supprimer un
            cours annulé. Les jetons, les libellés et les en-têtes de mails sont supprimés quand
            vous déconnectez Google ; les événements déjà créés restent dans votre agenda.
          </li>
          <li>
            <strong>Assistant IA</strong> (facultatif) : si vous reliez une IA avec votre clé API,
            cette clé, chiffrée, et le résultat de l&apos;analyse de vos mails (réponse attendue,
            temps estimé, date limite). Le texte des mails n&apos;est pas enregistré. La clé et les
            analyses sont effacées quand vous supprimez la clé dans les paramètres. Les objectifs
            proposés pour vos séances de révision sont enregistrés seulement si vous validez le
            plan. Avec l&apos;IA gratuite d&apos;OVHcloud, il n&apos;y a pas de clé : seuls votre
            choix et ces analyses sont enregistrés.
          </li>
          <li>
            <strong>Notifications</strong> (facultatif) : si vous les activez sur un appareil,
            l&apos;adresse d&apos;envoi fournie par son navigateur, chiffrée, et les alertes
            choisies. L&apos;adresse est effacée quand vous désactivez les notifications ou vous
            déconnectez.
          </li>
          <li>
            <strong>Sécurité</strong> : adresse IP et navigateur des sessions ouvertes, journal
            technique et journal d&apos;audit des actions sensibles (connexion, invitation,
            suppression de compte). Ces journaux ne contiennent strictement aucune donnée sensible :
            ni mot de passe, ni jeton, ni contenu de mail, ni note, devoir ou message École Directe
            ou Pronote. Dans l&apos;application Android, la puce du téléphone certifie aussi, à la
            connexion, que l&apos;application est authentique et le téléphone non modifié : Panel
            vérifie ce certificat sans l&apos;enregistrer ni le transmettre.
          </li>
        </ul>

        <h2>Finalités</h2>
        <p>
          Vos données ne servent qu&apos;à vous, et uniquement quand vous utilisez Panel : vous
          authentifier, afficher et synchroniser vos informations, proposer la planification de vos
          tâches et protéger le service contre les abus. La synchronisation automatique ne concerne
          que les services que vous avez vous-même liés (École Directe, Gmail), afin que vos
          informations soient à jour quand vous ouvrez l&apos;application et, si vous les avez
          activées, pour vous envoyer des notifications.
        </p>
        <p>
          <strong>L&apos;administrateur ne consulte pas vos données</strong> scolaires, vos tâches
          ni vos mails, ne les exporte pas et ne les utilise pas à d&apos;autres fins. Elles ne sont
          ni vendues, ni partagées, ni utilisées à des fins publicitaires, ni analysées pour établir
          des profils.
        </p>

        <h2>Cookies et stockage local</h2>
        <p>
          Panel utilise deux cookies strictement nécessaires, propres au site : un cookie de session
          et un cookie de protection contre la falsification de requêtes (CSRF), valables 14 jours
          au maximum. Une connexion avec Google en ajoute un, valable 10 minutes. Aucun cookie
          publicitaire ou de mesure d&apos;audience n&apos;est déposé et aucune police ou ressource
          externe n&apos;est chargée, sauf la vérification de sécurité de Cloudflare sur les pages
          de connexion.
        </p>
        <p>
          Pour fonctionner hors connexion, une copie de vos données récentes est enregistrée sur
          l&apos;appareil, sans chiffrement par Panel : notes, devoirs, emploi du temps, messages
          ouverts, tâches et liste de mails. Les fichiers téléchargés n&apos;en font pas partie.
          Cette copie est effacée à la déconnexion, y compris hors ligne, et à la première ouverture
          de Panel en ligne après l&apos;expiration de la session. Sur un appareil partagé,
          déconnectez-vous après utilisation.
        </p>

        <h2>Prestataires et destinataires</h2>
        <ul>
          <li>
            <strong>Cloudflare</strong> héberge l&apos;application et la base de données. Sur les
            pages de connexion et d&apos;invitation du site, son service Turnstile vérifie aussi,
            sans rien afficher, que la demande ne vient pas d&apos;un robot : il reçoit votre
            adresse IP et des informations techniques sur votre navigateur, traitées selon{' '}
            <a href={TURNSTILE_PRIVACY} target="_blank" rel="noopener noreferrer">
              l&apos;avenant de confidentialité de Turnstile
            </a>
            .
          </li>
          <li>
            <strong>Google</strong> (Gmail, Agenda, connexion Google), uniquement si vous activez
            ces fonctions. Par ailleurs, quand Panel ne répond pas, votre navigateur contacte un
            serveur de Google (connectivitycheck.gstatic.com) pour savoir si la panne vient de votre
            connexion : cette requête ne contient aucune donnée de Panel, mais Google reçoit votre
            adresse IP, comme pour toute visite.
          </li>
          <li>
            <strong>École Directe</strong> (Aplim), uniquement si vous liez votre compte. Les
            échanges passent par le relais décrit ci-dessous.
          </li>
          <li>
            <strong>Netlify</strong> héberge ce relais, uniquement pour École Directe : École
            Directe bloque les serveurs de Cloudflare, il faut donc un intermédiaire. Votre
            identifiant et votre mot de passe École Directe (au moment de la connexion), vos jetons
            de session et vos données scolaires y transitent. Les échanges sont chiffrés par HTTPS
            de part et d&apos;autre, mais le relais les traite en clair le temps de les transmettre.
            Il fonctionne sur les serveurs de Netlify aux États-Unis (infrastructure Amazon Web
            Services) : ces données sortent donc de l&apos;Union européenne le temps de
            l&apos;échange. Le relais n&apos;enregistre ni contenu, ni identifiant, ni jeton, et ne
            les journalise pas. Votre adresse IP ne lui est pas transmise.
          </li>
          <li>
            <strong>Pronote</strong> (Index Éducation, et l&apos;établissement qui héberge votre
            espace), uniquement si vous le rattachez. Panel s&apos;adresse directement à
            l&apos;adresse de votre espace Pronote, sans intermédiaire.
          </li>
          <li>
            <strong>Le fournisseur d&apos;IA que vous choisissez</strong>, uniquement si vous reliez
            une IA dans les paramètres : l&apos;expéditeur, l&apos;objet et le début de vos mails
            lui sont envoyés pour savoir s&apos;ils attendent une réponse. Si vous demandez des
            objectifs de révision, la matière, l&apos;énoncé du contrôle, la durée des séances et le
            nombre de jours restants lui sont aussi envoyés. Il les traite selon sa propre politique
            de confidentialité. Si vous choisissez l&apos;IA gratuite d&apos;OVHcloud, ces données
            lui sont envoyées directement par votre navigateur ou par l&apos;application Android :
            OVHcloud reçoit donc votre adresse IP, qu&apos;il conserve au moins un an avec la date
            de chaque requête. Selon son contrat, il ne conserve ni les textes envoyés ni les
            réponses, et ne s&apos;en sert pas pour entraîner des modèles.
          </li>
          <li>
            <strong>Le service de notifications de votre navigateur</strong> (Google pour Chrome et
            Android, Mozilla, Apple ou Microsoft) ou, dans l&apos;application Android, Firebase
            Cloud Messaging (Google), uniquement si vous activez les notifications. Il les achemine
            jusqu&apos;à votre appareil : leur contenu (matière d&apos;une nouvelle note ou
            d&apos;un nouveau devoir, expéditeur et objet d&apos;un mail, devoirs et tâches du
            lendemain) est chiffré de bout en bout et il ne peut pas le lire. Il sait seulement
            quand un envoi a lieu, et vers quel appareil.
          </li>
        </ul>
        <p>
          Panel n&apos;est pas affilié à Aplim (École Directe), à Index Éducation (Pronote), à
          Google, à Netlify ni aux fournisseurs d&apos;IA. Aucune donnée n&apos;est transmise à
          d&apos;autres tiers.
        </p>

        <h2>Sécurité</h2>
        <p>
          Vos notes École Directe, les jetons Google, École Directe et Pronote, votre clé API
          d&apos;IA et les données de connexion sont chiffrés (AES-256) par Panel avant d&apos;être
          enregistrés : même en lisant la base de données, on ne peut pas les consulter sans la clé,
          détenue par l&apos;administrateur. La base de données, qui contient aussi vos tâches et
          les en-têtes de vos mails, est en outre chiffrée au repos par l&apos;hébergeur. Aucun
          accès à vos données n&apos;est fait en dehors du fonctionnement normal de
          l&apos;application. Les échanges sont protégés par HTTPS, les sessions sont limitées dans
          le temps et la double authentification (TOTP) est disponible dans les paramètres du
          compte.
        </p>

        <h2>Durées de conservation</h2>
        <ul>
          <li>Données du compte : jusqu&apos;à la suppression du compte.</li>
          <li>Réponses École Directe et Pronote en cache : 7 jours au plus.</li>
          <li>Sessions : 14 jours, puis suppression automatique.</li>
          <li>Journaux techniques et d&apos;audit : 90 jours.</li>
          <li>Invitations et états de connexion expirés : purgés automatiquement chaque nuit.</li>
        </ul>

        <h2>Vos droits</h2>
        <p>
          Conformément au RGPD, vous pouvez accéder à vos données, les rectifier, les effacer, vous
          opposer à leur traitement ou en demander la portabilité. Vous pouvez déjà modifier votre
          profil, retirer une méthode de connexion ou déconnecter Google, École Directe et Pronote
          depuis l&apos;application. La suppression complète de votre compte (tâches, notes mises en
          cache, mails, photo, méthodes de connexion) est effectuée par l&apos;administrateur sur
          simple demande. Vous pouvez aussi révoquer l&apos;accès de Panel à tout moment depuis les
          paramètres de votre compte Google. En cas de désaccord, vous pouvez saisir la CNIL
          (cnil.fr).
        </p>

        <h2>Modifications</h2>
        <p>
          Cette politique peut évoluer avec l&apos;application. La date de dernière mise à jour
          figure en haut de la page. Continuer à utiliser Panel après une modification vaut
          acceptation de la nouvelle version.
        </p>

        <p className="privacy-back">
          <Link to="/login">Retour à la connexion</Link>
        </p>
      </main>
    </div>
  );
}
