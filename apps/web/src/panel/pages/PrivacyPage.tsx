/**
 * Politique de confidentialité : page publique (accessible sans connexion), habillée comme la page de
 * connexion d'EDP. Le texte décrit ce que le code de Panel fait réellement des données.
 */
import { Link } from 'react-router-dom';
import { useAuthConfig } from '../auth/LoginPage';
import PanelLogoFullWidth from '../../vendor/edp/components/graphics/PanelLogoFullWidth';
import './privacy.css';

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
        <p className="privacy-updated">Dernière mise à jour : 22 décembre 2026</p>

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
            <strong>Personne ne consulte vos informations.</strong> L&apos;administrateur
            n&apos;accède en aucun cas à vos informations personnelles ni à vos données scolaires :
            l&apos;interface d&apos;administration ne permet d&apos;ailleurs pas de les afficher.
          </li>
          <li>
            <strong>Votre mot de passe vous appartient.</strong> Il n&apos;est conservé que sous
            forme de hash : personne, pas même l&apos;administrateur, ne peut le lire. Si vous
            l&apos;oubliez, l&apos;administrateur peut générer un lien de réinitialisation, mais
            uniquement à votre demande ; il ne choisit ni ne voit jamais votre nouveau mot de passe.
          </li>
          <li>
            <strong>Un relais privé pour École Directe.</strong> Les échanges avec École Directe
            passent par un serveur hébergé par l&apos;administrateur lui-même, sur un serveur privé
            (VPS) protégé auquel personne d&apos;autre n&apos;a accès, et qui ne journalise aucune
            information vous concernant.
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
            est activé, photo de profil si vous en ajoutez une.
          </li>
          <li>
            <strong>Tâches et réglages</strong> : vos tâches (titre, description, échéance, durée
            estimée), vos préférences d&apos;affichage et l&apos;avancement de l&apos;assistant de
            première connexion.
          </li>
          <li>
            <strong>École Directe</strong> : après liaison, vos devoirs, messages et emploi du temps
            sont lus en direct auprès d&apos;École Directe et ne sont pas conservés sur le serveur.
            Seules vos dernières notes y sont mises en cache, chiffrées. Des jetons de session sont
            conservés, chiffrés. Votre mot de passe École Directe n&apos;est enregistré que si vous
            cochez « Enregistrer le mot de passe » en liant votre compte, après un avertissement :
            il est alors chiffré et sert uniquement à vous reconnecter automatiquement.
            L&apos;administrateur ne le consulte pas et n&apos;y accède pas : il est seulement
            enregistré. Vous pouvez l&apos;oublier à tout moment dans les paramètres ; il est aussi
            effacé si École Directe le refuse.
          </li>
          <li>
            <strong>Pronote</strong> : uniquement si vous rattachez votre espace Pronote, ce qui est
            facultatif. Votre mot de passe Pronote est transmis à Pronote au moment du rattachement
            et <strong>n&apos;est jamais enregistré</strong>. Panel conserve, chiffrés,
            l&apos;adresse de votre espace, votre identifiant Pronote, le nom des élèves du compte
            et le jeton de reconnexion délivré par Pronote, renouvelé à chaque connexion. Vos
            devoirs, notes, emploi du temps, vie scolaire et messages sont lus auprès de Pronote
            quand vous les consultez ; les dernières réponses sont gardées en cache, chiffrées,
            pendant 7 jours au plus. Tout est supprimé quand vous détachez Pronote.
          </li>
          <li>
            <strong>Google</strong> : si vous le connectez, votre adresse e-mail et votre
            identifiant Google, ainsi que des jetons d&apos;accès chiffrés. Pour Gmail, seuls
            l&apos;expéditeur, le destinataire, l&apos;objet, la date, l&apos;état lu/non lu, les
            libellés et la présence de pièces jointes sont mémorisés ; le contenu d&apos;un mail est
            chargé à l&apos;ouverture et n&apos;est jamais stocké. Ses images distantes sont lues
            par Panel à votre place : l&apos;expéditeur ne voit pas votre adresse IP, mais peut
            savoir que le mail a été ouvert. Votre agenda est lu pour calculer vos créneaux libres,
            et modifié seulement quand vous planifiez une tâche.
          </li>
          <li>
            <strong>Sécurité</strong> : adresse IP et navigateur des sessions ouvertes, journal
            technique et journal d&apos;audit des actions sensibles (connexion, invitation,
            suppression de compte). Ces journaux ne contiennent strictement aucune donnée sensible :
            ni mot de passe, ni jeton, ni contenu de mail, ni note, devoir ou message École Directe
            ou Pronote.
          </li>
        </ul>

        <h2>Finalités</h2>
        <p>
          Vos données ne servent qu&apos;à vous, et uniquement quand vous utilisez Panel : vous
          authentifier, afficher et synchroniser vos informations, proposer la planification de vos
          tâches et protéger le service contre les abus. La synchronisation automatique ne concerne
          que les services que vous avez vous-même liés (École Directe, Gmail), afin que vos
          informations soient à jour quand vous ouvrez l&apos;application.
        </p>
        <p>
          <strong>L&apos;administrateur n&apos;accède jamais à vos données</strong>, pour aucune de
          ces finalités : il ne les consulte pas, ne les exporte pas et ne les utilise pas à
          d&apos;autres fins. Elles ne sont ni vendues, ni partagées, ni utilisées à des fins
          publicitaires, ni analysées pour établir des profils.
        </p>

        <h2>Cookies et stockage local</h2>
        <p>
          Panel utilise deux cookies strictement nécessaires, propres au site : un cookie de session
          et un cookie de protection contre la falsification de requêtes (CSRF), valables 14 jours
          au maximum. Aucun cookie publicitaire ou de mesure d&apos;audience n&apos;est déposé et
          aucune police ou ressource externe n&apos;est chargée.
        </p>
        <p>
          Pour fonctionner hors connexion, une copie de vos données récentes est enregistrée sur
          l&apos;appareil. Elle est effacée à la déconnexion, y compris hors ligne, et quand la
          session expire.
        </p>

        <h2>Prestataires et destinataires</h2>
        <ul>
          <li>
            <strong>Cloudflare</strong> héberge l&apos;application et la base de données.
          </li>
          <li>
            <strong>Google</strong> (Gmail, Agenda, connexion Google), uniquement si vous activez
            ces fonctions.
          </li>
          <li>
            <strong>École Directe</strong> (Aplim), uniquement si vous liez votre compte. Les
            échanges passent par un relais hébergé par l&apos;administrateur lui-même sur un serveur
            privé (VPS) protégé, auquel personne d&apos;autre n&apos;a accès. Ce relais ne conserve
            ni contenu, ni identifiant, ni jeton, et ne journalise aucune information personnelle
            (ni adresse IP, ni identifiant, ni contenu).
          </li>
          <li>
            <strong>Pronote</strong> (Index Éducation, et l&apos;établissement qui héberge votre
            espace), uniquement si vous le rattachez. Panel s&apos;adresse directement à
            l&apos;adresse de votre espace Pronote, sans intermédiaire.
          </li>
        </ul>
        <p>
          Panel n&apos;est pas affilié à Aplim (École Directe), à Index Éducation (Pronote) ni à
          Google. Aucune donnée n&apos;est transmise à d&apos;autres tiers.
        </p>

        <h2>Sécurité</h2>
        <p>
          Vos notes École Directe, les jetons Google, École Directe et Pronote et les données de
          connexion sont chiffrés (AES-256) par Panel avant d&apos;être enregistrés : même en lisant
          la base de données, on ne peut pas les consulter sans la clé. La base de données, qui
          contient aussi vos tâches et les en-têtes de vos mails, est en outre chiffrée au repos par
          l&apos;hébergeur. Aucun accès à vos données n&apos;est fait en dehors du fonctionnement
          normal de l&apos;application. Les échanges sont protégés par HTTPS, les sessions sont
          limitées dans le temps et la double authentification (TOTP) est disponible dans les
          paramètres du compte.
        </p>

        <h2>Durées de conservation</h2>
        <ul>
          <li>Données du compte : jusqu&apos;à la suppression du compte.</li>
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
