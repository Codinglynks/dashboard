package app.panel.dashboard.domain

import java.time.LocalDate

/*
 * Phrases d'encouragement, portées de apps/web/src/edp/encouragement-phrases.ts. La même phrase reste affichée toute la
 * journée pour un même élément.
 */

private val GRADE_PHRASES = mapOf(
    "star" to listOf(
        "Note maximale, rien à ajouter !",
        "Le sans-faute, tout simplement.",
        "Tous les points y sont. Bravo !",
        "Difficile de faire mieux que le maximum.",
        "Un devoir parfait, savourez !",
        "Rien à corriger, tout est là.",
    ),
    "bestStudent" to listOf(
        "Personne n’a fait mieux dans la classe.",
        "La meilleure note de la classe, c’est la vôtre !",
        "Tout en haut du classement. Bravo !",
        "La note Max, c’est vous.",
        "La classe a trouvé sa meilleure note.",
    ),
    "stonks" to listOf(
        "Votre moyenne dans cette matière vous dit merci.",
        "Mieux que votre moyenne habituelle, continuez !",
        "Ça monte ! Gardez le rythme.",
        "Un cran au-dessus de vos notes précédentes.",
        "La courbe part dans le bon sens.",
        "Le travail finit toujours par se voir.",
    ),
    "greatStudent" to listOf(
        "Au-dessus de la moyenne de la classe, bien joué !",
        "Vous faites mieux que la moyenne de la classe.",
        "La moyenne de la classe est derrière vous.",
        "Du bon côté de la moyenne.",
        "Une longueur d’avance sur la moyenne de la classe.",
    ),
    "keepOnFire" to listOf(
        "De quoi attiser le feu de la Streak.",
        "Un bon départ, à confirmer sur la prochaine note.",
        "Une bûche de plus dans le feu de la Streak.",
        "La Streak apprécie.",
    ),
    "meh" to listOf(
        "Pile sur votre moyenne : la régularité, ça compte.",
        "Fidèle à votre moyenne, au centième près.",
        "Ni plus, ni moins : vous tenez le cap.",
        "Constance parfaite dans cette matière.",
    ),
    "correct" to listOf(
        "La moyenne est là, la suite peut monter.",
        "Une base solide pour la prochaine note.",
        "C’est acquis. Reste à viser un peu plus haut.",
        "Quelques points à aller chercher la prochaine fois.",
        "Un coup d’œil à la correction, et ça repart.",
    ),
    "low" to listOf(
        "Une note ne résume pas une année.",
        "Ça arrive à tout le monde. La prochaine sera l’occasion de remonter.",
        "Reprendre la correction à tête reposée aide souvent.",
        "Un devoir plus difficile que les autres, rien d’irrattrapable.",
        "Le plus utile maintenant : comprendre ce qui a coincé.",
        "Une question à votre professeur peut tout débloquer.",
        "Il y aura d’autres notes pour vous rattraper.",
    ),
)

private val STREAK_PHRASES = mapOf(
    "empty" to listOf(
        "La Streak attend votre première note.",
        "Pas encore de note : tout est possible.",
        "Le feu n’attend qu’une première note.",
    ),
    "zero" to listOf(
        "Une bonne note suffit pour allumer le feu.",
        "Tout commence par une première étincelle.",
        "La prochaine note peut lancer la Streak.",
        "Le bois est prêt, il manque l’étincelle.",
    ),
    "lost" to listOf(
        "La flamme s’est éteinte, la prochaine note peut la rallumer.",
        "Vous avez déjà su l’allumer, vous saurez recommencer.",
        "On souffle sur les braises et c’est reparti.",
        "Remise à zéro. Le record, lui, reste.",
        "Une nouvelle Streak commence toujours à zéro.",
    ),
    "start" to listOf(
        "Les premières étincelles sont là.",
        "Le feu prend doucement.",
        "C’est lancé, à la prochaine note !",
        "Un bon début, ne laissez pas refroidir.",
        "La flamme est petite, mais elle est là.",
    ),
    "growing" to listOf(
        "Ça commence à chauffer !",
        "La flamme grandit, continuez comme ça.",
        "Votre moyenne prend de la hauteur.",
        "Le feu a bien pris.",
        "Belle série, gardez le rythme !",
    ),
    "hot" to listOf(
        "Attention, c’est brûlant !",
        "Le feu ne faiblit pas.",
        "Rien ne semble arrêter cette série.",
        "La chaleur se sent d’ici.",
        "Quelle série ! Votre moyenne en profite.",
    ),
    "blazing" to listOf(
        "C’est un véritable brasier !",
        "À ce niveau-là, on ne compte plus.",
        "Un incendie que personne ne veut éteindre.",
        "Votre moyenne n’a plus froid depuis longtemps.",
        "Impressionnant. Tout simplement.",
    ),
    "record" to listOf(
        "C’est votre record, et il peut encore grimper !",
        "Votre Streak n’est jamais montée aussi haut sur cette période.",
        "Au sommet de votre série. La suite s’écrit maintenant.",
        "Chaque nouvelle note peut battre le record.",
        "Record en cours, on ne lâche rien !",
    ),
    "over" to listOf(
        "Période terminée, une nouvelle Streak commence à la prochaine.",
        "Page tournée : la prochaine période repart de zéro.",
        "Cette période est finie, place à la suivante.",
    ),
)

private val DAY_PHRASES = mapOf(
    "exam" to listOf(
        "Tout est prêt pour l’évaluation. Bon courage !",
        "Révisions terminées, il n’y a plus qu’à se faire confiance.",
        "Tout est coché, évaluation comprise. Reposez-vous bien.",
        "Le plus dur est fait. Bonne chance pour l’évaluation !",
    ),
    "today" to listOf(
        "Tout est fait pour aujourd’hui, bien joué !",
        "Rien ne manque pour aujourd’hui.",
        "La journée est bouclée côté devoirs.",
        "Aujourd’hui, vous êtes à jour.",
    ),
    "tomorrow" to listOf(
        "Tout est fait pour demain, profitez de votre soirée !",
        "Demain est prêt. Vous pouvez souffler.",
        "Plus rien à faire pour demain.",
        "Le sac est presque prêt, les devoirs aussi.",
        "Demain peut arriver tranquillement.",
    ),
    "later" to listOf(
        "Tout est fait, et en avance !",
        "Une journée de moins à préparer.",
        "C’est fait, vous pouvez passer à autre chose.",
        "Vous avez pris de l’avance, profitez-en.",
        "Tout est coché. Bien joué !",
        "Un jour bouclé, l’esprit tranquille.",
    ),
)

/** Points forts, du plus au moins remarquable. */
private val BADGE_MOODS = listOf(
    Badge.STAR to "star",
    Badge.BEST_STUDENT to "bestStudent",
    Badge.STONKS to "stonks",
    Badge.GREAT_STUDENT to "greatStudent",
    Badge.KEEP_ON_FIRE to "keepOnFire",
    Badge.MEH to "meh",
)

private fun pick(phrases: List<String>, key: String, today: LocalDate) = phrases[Math.floorMod("$key:$today".hashCode(), phrases.size)]

fun gradePhrase(grade: Grade, today: LocalDate): String? {
    val value = grade.value ?: return null
    if (!grade.isReal || grade.scale <= 0) return null
    val mood = BADGE_MOODS.find { it.first in grade.badges }?.second ?: if (value / grade.scale >= 0.5) "correct" else "low"
    return pick(GRADE_PHRASES.getValue(mood), grade.id, today)
}

fun streakPhrase(period: Period, today: LocalDate): String {
    val streak = period.streak
    val mood = when {
        period.end != null && today > period.end -> "over"
        period.grades.none { it.isReal && it.value != null } -> "empty"
        streak <= 0 -> if (period.maxStreak > 0) "lost" else "zero"
        streak < 3 -> "start"
        streak >= period.maxStreak -> "record"
        streak < 6 -> "growing"
        streak < 10 -> "hot"
        else -> "blazing"
    }
    return pick(STREAK_PHRASES.getValue(mood), "${period.key}:$streak", today)
}

/** Jour dont tous les devoirs sont faits ; rien pour un jour passé. */
fun dayPhrase(items: List<NotebookItem>, day: LocalDate, today: LocalDate): String? {
    if (day < today || items.isEmpty() || items.any { !it.isDone }) return null
    val mood = when {
        items.any { it is HomeworkItem && it.isExam } -> "exam"
        day == today -> "today"
        day == today.plusDays(1) -> "tomorrow"
        else -> "later"
    }
    return pick(DAY_PHRASES.getValue(mood), day.toString(), today)
}
