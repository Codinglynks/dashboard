
import { useState, useEffect } from "react";

import PanelLogoFullWidth from "../../graphics/PanelLogoFullWidth";
import EmptyStateIllustration from "../../graphics/EmptyStateIllustration";
import EDPVersion from "../buttons/EDPVersion";
import KeyboardKey from "../KeyboardKey";

import "./AppLoading.css";

// Panel : messages réécrits (les textes d'origine présentaient l'application comme Ecole Directe Plus).
const loadingScreenTips = [
    { message: <span>Astuce du jour : appuyez sur <KeyboardKey keyName="Control">Ctrl</KeyboardKey> <KeyboardKey keyName="Alt">Alt</KeyboardKey> <KeyboardKey keyName="t">T</KeyboardKey> pour changer de thème rapidement</span>, weight: 1 },
    { message: <span>Astuce du jour : planifiez une tâche dans un créneau libre depuis le cahier de texte.</span>, weight: 1 },
    { message: <span>Astuce du jour : transformez un mail en tâche depuis la messagerie.</span>, weight: 1 },
    { message: <span>Astuce du jour : affichez ou masquez l'agenda Google dans l'emploi du temps.</span>, weight: 1 },
    { message: <span>Chargement... mais ne vous inquiétez pas, ça vaut le coup d'attendre.</span>, weight: 1 },
];

function getRandomInt(min, max) {
    return min + Math.floor(Math.random()*(max - min + 1));
}


function pickRandomSentence() {
    return loadingScreenTips[getRandomInt(0, loadingScreenTips.length - 1)].message;
}

export default function AppLoading({ currentEDPVersion }) {
    // States

    // const [randomSentences, setRandomSentences] = useState(loadingScreenTips[1].message);
    const [randomSentences, setRandomSentences] = useState([pickRandomSentence()]);
    
    // Behavior
    useEffect(() => {
        const handleKeyDown = (event) => {
            if (event.key === "Enter" || event.key === " " || event.key === "ArrowRight") {
                setRandomSentences((previousSentences) => [...previousSentences, pickRandomSentence()]);
            } else if (event.key === "ArrowLeft" || event.key === "Backspace") {
                setRandomSentences((previousSentences) => {
                    if (previousSentences.length > 1) {
                        return previousSentences.toSpliced(previousSentences.length-1, 1);                        
                    }
                    
                    return previousSentences;
                });
            }
        }

        document.addEventListener("keydown", handleKeyDown);

        return () => {
            document.removeEventListener("keydown", handleKeyDown);           
        }
        
    }, [])

    // JSX DISCODO
    return (
        <div id="app-loading">
            <PanelLogoFullWidth />
            <div id="loading-box">
                <div id="walking-illustration">
                    <EmptyStateIllustration animated />
                </div>
                <h1>Chargement en cours...</h1>
                <p id="loading-screen-tip">
                    {randomSentences.at(-1)}
                </p>
                {/* {loadingScreenTips.map((tip, index) => <p key={index} id="loading-screen-tip">{tip.message}</p>)} */}
                {/* à décommenter pour display tous les msg de manière clean (plus les 2 lignes css dans #loading-box) */}
            </div>
        </div>
    )
}



// Il y a plusieurs pattern de phrases : Astuce du jour ; Citation inspirante ; Le saviez-vous ? ; et les autres

/* faire liste d'objet avec message + condition pour les msg avec condition (genre is compte parent, l'heure qu'il est...)*/
/*
Astuce du jour : utilisez le raccourcis Crtl + Alt + Flèches droite/gauche pour changer rapidement de page
# Astuce du jour : changer de thème entre clair et sombre directement depuis le menu de sélection du compte
Astuce du jour : un site web, c'est bien. Une application, c'est mieux. Accédez aux paramètres pour installer Ecole Directe Plus comme application

Vous accédez à Ecole Directe Plus depuis un grille-pain ? Aidez-le un peu et diminuez la qualité de l'affichage dans les paramètres

Si vous êtes victime de harcèlement scolaire, ce numéro est là pour vous aider : 03 69 69 69

// En vri no joke je pense que ce genre de msg friendly ca peut carry pour avoir une bonne image chez les profs et tout

Un avis, une suggestion ? Partager votre experience à travers la page de retour
Vous n'avez pas les mots pour décrire l'élégance d'Ecole Directe Plus ? Partagez nous ces non-mots à travers la page de retour
# Appel à tous les extravertis, et les autres aussi : nous serions ravis de connaitre votre avis : partagez vos commentaires à travers la page de retours.

EcoleDirecte ? tki (insolence)

Nous avons pensé Ecole Directe Plus pour qu'il fonctionne sur tous les appareils, même votre réfrigérateur connecté

Apprendre, c'est bien. Mais avez-vous essayé de ne rien faire ? C'est aussi assez cool.

Le chargement est plus long que prévu. Profitez de cette pause pour faire 10 pompes.

Le brevet/bac approche et vous êtes encore dans le déni ? Et bien bon courage car nous sommes incapables de vous aider

# Vous pouvez accéder à Ecole Directe Plus depuis n'importe où, à n'importe quelle heure, et à partir de n'importe quel appareil. Vous avez l'embarras du choix

Nous avons pensé à ceux qui ont un petit forfait. Accédez aux paramètres et activez le chargement dynamique

# Vous avez battu votre score de Streak ? Félicitation, mais conservez votre humilité car vous n'êtes pas le seul

// TODO : Ecole Directe Plus est un site web gratuit, libre et open source.

#RACISTE Nous croiriez-vous si l'on vous dit qu'il y a plus d'easter-eggs sur EDP que de chinois ?

#RACISTE Ecole Directe Plus traite avec équité toutes les races humaines, même les inférieures

# La confidentialité des données de nos utilisateurs compte pour nous, mais les bénéfices aussi, donc la question est vite répondue

Rafraichissez cette page, vous verrez peut-être un Canardman sauvage apparaître

Chargement... Ce processus peut être long. Heureusement, ce canard plein d'empathie est là pour vous.

Vous trouvez ce chargement excitant ? Attendez de voir la suite

Le saviez-vous : rien n'est plus insupportable que de développer avec react et css

Le saviez-vous : nous possédons un compte twitter, instagram, youtube, et un serveur discord

Le saviez-vous : Ces mots ont été écrit lors d'une nuit blanche

Le saviez-vous : En moyenne, une personne passe 6 mois de sa vie à attendre que les pages chargent. Profitez de ces moments précieux.

Le saviez-vous : Les dauphins dorment d'un seul œil à la fois. Essayez de faire ça pendant que vous attendez ici

Citation pseudo-motivante : "Le chargement est le commencement de la sagesse numérique." - Peut-être que quelqu'un l'a dit un jour.

Canardman est de tout cœur avec vous pendant ce chargement. Il sait à quel point c'est long.

Canardman vous encourage à prendre une profonde respiration pendant ce chargement. Inspirez... Expirez...

Canardman veut vous rappeler que les bonnes choses prennent du temps

Prenez un moment pour apprécier à quel point Canardman est mignon pendant que vous attendez patiemment

Canardman a un secret : il rêve de voyager dans le temps pour voir si le chargement sera terminé un jour

Saviez-vous que le temps d'attente pour le chargement est directement proportionnel à l'impatience ressentie ?

Le chargement peut sembler éternel, mais rappelez-vous qu'il y a des trous noirs dans l'espace qui attendent depuis des milliards d'années.

Ecole Directe Plus a une histoire. On a un background.

# Le charnel est futile, le stoïcisme doit triompher, et Ecole Directe Plus doit régner

Ecole Directe Plus utilise des techniques de gamification afin de vous motiver à toujours vous dépasser
Ecole Directe Plus utilise beaucoup de flexboxs
Ecole Directe Plus a recourt au framework React pour fonctionner
Ecole Directe Plus fonctionne sur React, un framework front-end qui nous permet d'adopter un modèle de programmation déclaratif avec des composants réutilisables et qui utilise une architecture virtuelle du DOM, permettant ainsi une manipulation efficace et dynamique de l'interface utilisateur grâce à des mises à jour incrémentielles optimisées.
Pour fonctionner, Ecole Directe Plus calcule l’équation de l’hyperplan tangent à l’origine d’une sous-variété différentielle de dimension n

Vous n'aimez pas votre emploi du temps ? Ne vous inquiétez pas, il changera bientôt
Chargement... mais ne vous inquiétez pas, ça vaut le coup d'attendre
Chargement... La patience est une vertu, mais nous allons tout de même essayer d'accélérer les choses.
Nous savons que le chargement est ennuyeux, mais c'est toujours mieux que de faire un exposé sur les cailloux
Attendez-vous à quelque chose de spectaculaire. C'est pour ça que ça prend un peu plus de temps.
Nous sommes désolés pour l'attente, mais il y a un prix à payer pour la perfection.
# En attendant le chargement, voici une blague : pourquoi 6 est-il terrifié par 7 ? Because 7, 8, 9 !
Le saviez-vous ? Le nom de notre mascotte est “Canardman”, qui signifie dans la langue de molière “homme canard”.
# La mort est un vêtement que tout le monde portera
# Zénon est à l’origine du courant philosophique du stoïcisme.
Vous avez eu une mauvaise note ? Faites de cette frustration la motivation de demain.
Il est {heure}, tu devrais déjà être couché jeune voyageur./tu devrais travailler./tu devrais te lever
Il demeure une gargantuesque différence entre un élève qui travaille par contrainte, et un élève qui travaille par volonté





voila tu te Couviendras t'auras la substantifique moelle en mode mm proba pour matière et normal et après if matière re random.choose dans les phrases de matièes
*/

