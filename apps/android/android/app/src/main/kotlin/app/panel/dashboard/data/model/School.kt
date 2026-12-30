package app.panel.dashboard.data.model

import kotlinx.serialization.Serializable

/* Réponses d'École Directe filtrées par l'API (packages/shared/src/ed-raw.ts), et statuts des comptes scolaires. */

enum class School(val id: String, val label: String) {
    ECOLE_DIRECTE("ecoledirecte", "École Directe"),
    PRONOTE("pronote", "Pronote"),
    ;

    companion object {
        fun of(id: String) = entries.find { it.id == id } ?: ECOLE_DIRECTE
    }
}

@Serializable
data class Student(val id: Long, val name: String, val className: String? = null)

/** Statut École Directe ou Pronote (`url`, `kind` et `username` : Pronote seulement). */
@Serializable
data class SchoolStatus(
    val linked: Boolean = false,
    val displayName: String? = null,
    val students: List<Student> = emptyList(),
    val selectedStudentId: Long? = null,
    val needsReauth: Boolean = false,
    val passwordSaved: Boolean = false,
    val lastSyncAt: String? = null,
    val lastStatus: String? = null,
    val lastError: String? = null,
    val url: String? = null,
    val kind: String? = null,
    val username: String? = null,
    /** Pronote rattaché par QR code : la reconnexion en demande un nouveau. */
    val qr: Boolean = false,
)

@Serializable
data class SchoolDocument(
    @Serializable(LooseString::class) val id: String = "",
    @Serializable(LooseString::class) val libelle: String = "",
    @Serializable(LooseString::class) val date: String = "",
    @Serializable(LooseString::class) val type: String = "",
)

// --- Cahier de textes ---

@Serializable
data class HomeworkSummary(
    @Serializable(LooseLong::class) val idDevoir: Long = 0,
    @Serializable(LooseString::class) val matiere: String = "",
    @Serializable(LooseString::class) val codeMatiere: String = "",
    @Serializable(LooseBoolean::class) val aFaire: Boolean = false,
    @Serializable(LooseString::class) val donneLe: String = "",
    @Serializable(LooseBoolean::class) val effectue: Boolean = false,
    @Serializable(LooseBoolean::class) val interrogation: Boolean = false,
)

@Serializable
data class HomeworkList(val days: Map<String, List<HomeworkSummary>> = emptyMap(), val complete: Boolean = true)

@Serializable
data class SessionContent(
    @Serializable(LooseString::class) val contenu: String = "",
    val documents: List<SchoolDocument> = emptyList(),
)

object SessionContentOrNull : ObjectOrNull<SessionContent>(SessionContent.serializer())

@Serializable
data class HomeworkBody(
    @Serializable(LooseLong::class) val idDevoir: Long = 0,
    @Serializable(LooseString::class) val contenu: String = "",
    @Serializable(LooseString::class) val donneLe: String = "",
    @Serializable(LooseBoolean::class) val effectue: Boolean = false,
    val documents: List<SchoolDocument> = emptyList(),
    @Serializable(SessionContentOrNull::class) val contenuDeSeance: SessionContent? = null,
)

object HomeworkBodyOrNull : ObjectOrNull<HomeworkBody>(HomeworkBody.serializer())

@Serializable
data class DaySubject(
    @Serializable(LooseLong::class) val id: Long = 0,
    @Serializable(LooseString::class) val matiere: String = "",
    @Serializable(LooseString::class) val codeMatiere: String = "",
    @Serializable(LooseString::class) val nomProf: String = "",
    @Serializable(LooseBoolean::class) val interrogation: Boolean = false,
    @Serializable(HomeworkBodyOrNull::class) val aFaire: HomeworkBody? = null,
    @Serializable(SessionContentOrNull::class) val contenuDeSeance: SessionContent? = null,
)

@Serializable
data class HomeworkDay(val date: String, val matieres: List<DaySubject> = emptyList())

// --- Emploi du temps ---

@Serializable
data class Course(
    @Serializable(LooseLong::class) val id: Long = 0,
    @Serializable(LooseString::class) val text: String = "",
    @Serializable(LooseString::class) val matiere: String = "",
    @Serializable(LooseString::class) val codeMatiere: String = "",
    @Serializable(LooseString::class) val typeCours: String = "",
    /** « AAAA-MM-JJ HH:MM », heure de l'établissement. */
    @Serializable(LooseString::class) val start_date: String = "",
    @Serializable(LooseString::class) val end_date: String = "",
    @Serializable(LooseString::class) val color: String = "",
    @Serializable(LooseString::class) val prof: String = "",
    @Serializable(LooseString::class) val salle: String = "",
    @Serializable(LooseString::class) val groupe: String = "",
    @Serializable(LooseString::class) val classe: String = "",
    @Serializable(LooseBoolean::class) val isModifie: Boolean = false,
    @Serializable(LooseBoolean::class) val isAnnule: Boolean = false,
    @Serializable(LooseBoolean::class) val contenuDeSeance: Boolean = false,
    @Serializable(LooseBoolean::class) val devoirAFaire: Boolean = false,
) {
    val subject get() = matiere.ifBlank { text }.ifBlank { typeCours }
}

@Serializable
class Courses(val courses: List<Course> = emptyList())

// --- Notes ---

@Serializable
data class Teacher(@Serializable(LooseString::class) val nom: String = "")

@Serializable
data class Appreciation(@Serializable(LooseString::class) val appreciation: String = "")

@Serializable
data class Discipline(
    @Serializable(LooseString::class) val id: String = "",
    @Serializable(LooseString::class) val codeMatiere: String = "",
    @Serializable(LooseString::class) val codeSousMatiere: String = "",
    @Serializable(LooseString::class) val discipline: String = "",
    @Serializable(LooseBoolean::class) val groupeMatiere: Boolean = false,
    @Serializable(LooseBoolean::class) val sousMatiere: Boolean = false,
    @Serializable(LooseString::class) val coef: String = "",
    @Serializable(LooseString::class) val effectif: String = "",
    @Serializable(LooseString::class) val rang: String = "",
    @Serializable(LooseString::class) val moyenneClasse: String = "",
    @Serializable(LooseString::class) val moyenneMin: String = "",
    @Serializable(LooseString::class) val moyenneMax: String = "",
    val professeurs: List<Teacher> = emptyList(),
    val appreciations: List<Appreciation> = emptyList(),
)

@Serializable
data class PeriodSubjects(
    @Serializable(LooseString::class) val nomPP: String = "",
    @Serializable(LooseString::class) val appreciationPP: String = "",
    val disciplines: List<Discipline> = emptyList(),
)

@Serializable
data class RawPeriod(
    @Serializable(LooseString::class) val codePeriode: String = "",
    @Serializable(LooseString::class) val periode: String = "",
    @Serializable(LooseBoolean::class) val annuel: Boolean = false,
    @Serializable(LooseString::class) val dateDebut: String = "",
    @Serializable(LooseString::class) val dateFin: String = "",
    @Serializable(LooseBoolean::class) val examenBlanc: Boolean = false,
    val ensembleMatieres: PeriodSubjects = PeriodSubjects(),
)

@Serializable
data class RawSkill(
    @Serializable(LooseString::class) val idElemProg: String = "",
    @Serializable(LooseString::class) val libelleCompetence: String = "",
    @Serializable(LooseString::class) val descriptif: String = "",
    @Serializable(LooseString::class) val valeur: String = "",
)

@Serializable
data class RawGrade(
    @Serializable(LooseString::class) val id: String = "",
    @Serializable(LooseString::class) val devoir: String = "",
    @Serializable(LooseString::class) val codePeriode: String = "",
    @Serializable(LooseString::class) val codeMatiere: String = "",
    @Serializable(LooseString::class) val codeSousMatiere: String = "",
    @Serializable(LooseString::class) val libelleMatiere: String = "",
    @Serializable(LooseString::class) val typeDevoir: String = "",
    @Serializable(LooseString::class) val commentaire: String = "",
    @Serializable(LooseString::class) val uncSujet: String = "",
    @Serializable(LooseString::class) val uncCorrige: String = "",
    @Serializable(LooseString::class) val coef: String = "",
    @Serializable(LooseString::class) val noteSur: String = "",
    @Serializable(LooseString::class) val valeur: String = "",
    @Serializable(LooseBoolean::class) val nonSignificatif: Boolean = false,
    @Serializable(LooseString::class) val date: String = "",
    @Serializable(LooseString::class) val dateSaisie: String = "",
    @Serializable(LooseString::class) val moyenneClasse: String = "",
    @Serializable(LooseString::class) val minClasse: String = "",
    @Serializable(LooseString::class) val maxClasse: String = "",
    val elementsProgramme: List<RawSkill> = emptyList(),
)

@Serializable
data class GradeSettings(
    @Serializable(LooseBoolean::class) val moyenneMin: Boolean = false,
    @Serializable(LooseBoolean::class) val moyenneMax: Boolean = false,
    @Serializable(LooseBoolean::class) val coefficientNote: Boolean = false,
    @Serializable(LooseBoolean::class) val moyenneRang: Boolean = false,
)

@Serializable
data class RawGrades(
    val periodes: List<RawPeriod> = emptyList(),
    val notes: List<RawGrade> = emptyList(),
    val parametrage: GradeSettings = GradeSettings(),
)

@Serializable
data class StoredSkill(val id: String, val name: String, val level: Int? = null)

/** Note enregistrée par la synchronisation : repli quand l'école ne répond pas. */
@Serializable
data class StoredGrade(
    val ref: String,
    val subject: String,
    val title: String? = null,
    val date: String? = null,
    val value: String? = null,
    val outOf: String? = null,
    val coef: String? = null,
    val classAvg: String? = null,
    val skills: List<StoredSkill> = emptyList(),
)

@Serializable
class StoredGrades(val grades: List<StoredGrade> = emptyList())

@Serializable
data class GradeGoal(
    val period: String,
    val subject: String,
    /** Moyenne visée, toujours sur 20. */
    val target: Double,
    val coef: Double,
    val tests: Int? = null,
)

@Serializable
class GradeGoals(val goals: List<GradeGoal> = emptyList())

// --- Messagerie ---

@Serializable
data class Person(
    @Serializable(LooseLong::class) val id: Long = 0,
    @Serializable(LooseString::class) val name: String = "",
    @Serializable(LooseString::class) val nom: String = "",
    @Serializable(LooseString::class) val prenom: String = "",
    @Serializable(LooseString::class) val civilite: String = "",
    @Serializable(LooseString::class) val role: String = "",
) {
    val label get() = listOf(civilite, prenom, nom).filter { it.isNotBlank() }.joinToString(" ").ifBlank { name }
}

object PersonOrNull : ObjectOrNull<Person>(Person.serializer())

@Serializable
data class SchoolMessage(
    @Serializable(LooseLong::class) val id: Long = 0,
    @Serializable(LooseBoolean::class) val read: Boolean = true,
    @Serializable(LooseLong::class) val idClasseur: Long = 0,
    @Serializable(LooseBoolean::class) val canAnswer: Boolean = false,
    @Serializable(LooseString::class) val subject: String = "",
    @Serializable(LooseString::class) val date: String = "",
    @Serializable(PersonOrNull::class) val from: Person? = null,
    val to: List<Person> = emptyList(),
    val files: List<SchoolDocument> = emptyList(),
    @Serializable(LooseString::class) val content: String = "",
)

@Serializable
data class MessageFolder(@Serializable(LooseLong::class) val id: Long = 0, @Serializable(LooseString::class) val libelle: String = "")

@Serializable
data class MessageLists(
    val received: List<SchoolMessage> = emptyList(),
    val sent: List<SchoolMessage> = emptyList(),
    val archived: List<SchoolMessage> = emptyList(),
    val draft: List<SchoolMessage> = emptyList(),
)

@Serializable
data class SchoolMessages(val classeurs: List<MessageFolder> = emptyList(), val messages: MessageLists = MessageLists())

@Serializable
data class Recipient(val type: String, val id: Long, val name: String, val detail: String? = null) {
    val key get() = "$type-$id"
}

@Serializable
class Recipients(val recipients: List<Recipient> = emptyList())

// --- Vie scolaire et documents ---

@Serializable
data class SchoolLifeItem(
    @Serializable(LooseString::class) val id: String = "",
    @Serializable(LooseString::class) val typeElement: String = "",
    @Serializable(LooseString::class) val date: String = "",
    @Serializable(LooseString::class) val displayDate: String = "",
    @Serializable(LooseString::class) val libelle: String = "",
    @Serializable(LooseString::class) val motif: String = "",
    @Serializable(LooseBoolean::class) val justifie: Boolean = false,
    @Serializable(LooseString::class) val commentaire: String = "",
    @Serializable(LooseString::class) val aFaire: String = "",
    @Serializable(LooseString::class) val par: String = "",
)

@Serializable
data class SchoolLife(
    val absencesRetards: List<SchoolLifeItem> = emptyList(),
    val sanctionsEncouragements: List<SchoolLifeItem> = emptyList(),
)

@Serializable
data class SchoolDocuments(
    val administratifs: List<SchoolDocument> = emptyList(),
    val notes: List<SchoolDocument> = emptyList(),
    val viescolaire: List<SchoolDocument> = emptyList(),
    val entreprises: List<SchoolDocument> = emptyList(),
    val factures: List<SchoolDocument> = emptyList(),
)
