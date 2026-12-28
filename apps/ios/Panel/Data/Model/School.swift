import Foundation

/* Réponses d'École Directe filtrées par l'API (packages/shared/src/ed-raw.ts), et statuts des comptes scolaires. */

enum School: String, CaseIterable, Sendable {
    case ecoleDirecte = "ecoledirecte"
    case pronote

    var id: String { rawValue }

    var label: String {
        switch self {
        case .ecoleDirecte: "École Directe"
        case .pronote: "Pronote"
        }
    }

    static func of(_ id: String) -> School { School(rawValue: id) ?? .ecoleDirecte }
}

struct Student: Decodable, Equatable, Hashable, Identifiable, Sendable {
    let id: Int
    let name: String
    var className: String?
}

/// Statut École Directe ou Pronote (`url`, `kind` et `username` : Pronote seulement).
struct SchoolStatus: Decodable, Equatable, Sendable {
    @OrDefault var linked: Bool = false
    var displayName: String?
    @OrDefault var students: [Student] = []
    var selectedStudentId: Int?
    @OrDefault var needsReauth: Bool = false
    @OrDefault var passwordSaved: Bool = false
    var lastSyncAt: String?
    var lastStatus: String?
    var lastError: String?
    var url: String?
    var kind: String?
    var username: String?
}

struct SchoolDocument: Decodable, Equatable, Hashable, Sendable {
    @LooseString var id: String = ""
    @LooseString var libelle: String = ""
    @LooseString var date: String = ""
    @LooseString var type: String = ""
}

// MARK: - Cahier de textes

struct HomeworkSummary: Decodable, Equatable, Hashable, Sendable {
    @LooseInt var idDevoir: Int = 0
    @LooseString var matiere: String = ""
    @LooseString var codeMatiere: String = ""
    @LooseBool var aFaire: Bool = false
    @LooseString var donneLe: String = ""
    @LooseBool var effectue: Bool = false
    @LooseBool var interrogation: Bool = false
}

struct HomeworkList: Decodable, Sendable {
    @OrDefault var days: [String: [HomeworkSummary]] = [:]
    @Or<IsTrue> var complete: Bool = true
}

struct SessionContent: Decodable, Equatable, Hashable, Sendable {
    @LooseString var contenu: String = ""
    @OrDefault var documents: [SchoolDocument] = []
}

struct HomeworkBody: Decodable, Equatable, Hashable, Sendable {
    @LooseInt var idDevoir: Int = 0
    @LooseString var contenu: String = ""
    @LooseString var donneLe: String = ""
    @LooseBool var effectue: Bool = false
    @OrDefault var documents: [SchoolDocument] = []
    @ObjectOrNil var contenuDeSeance: SessionContent? = nil
}

struct DaySubject: Decodable, Equatable, Hashable, Sendable {
    @LooseInt var id: Int = 0
    @LooseString var matiere: String = ""
    @LooseString var codeMatiere: String = ""
    @LooseString var nomProf: String = ""
    @LooseBool var interrogation: Bool = false
    @ObjectOrNil var aFaire: HomeworkBody? = nil
    @ObjectOrNil var contenuDeSeance: SessionContent? = nil
}

struct HomeworkDay: Decodable, Sendable {
    let date: String
    @OrDefault var matieres: [DaySubject] = []
}

// MARK: - Emploi du temps

struct Course: Decodable, Equatable, Hashable, Sendable {
    @LooseInt var id: Int = 0
    @LooseString var text: String = ""
    @LooseString var matiere: String = ""
    @LooseString var codeMatiere: String = ""
    @LooseString var typeCours: String = ""
    /// « AAAA-MM-JJ HH:MM », heure de l'établissement.
    @LooseString var startDate: String = ""
    @LooseString var endDate: String = ""
    @LooseString var color: String = ""
    @LooseString var prof: String = ""
    @LooseString var salle: String = ""
    @LooseString var groupe: String = ""
    @LooseString var classe: String = ""
    @LooseBool var isModifie: Bool = false
    @LooseBool var isAnnule: Bool = false
    @LooseBool var contenuDeSeance: Bool = false
    @LooseBool var devoirAFaire: Bool = false

    var subject: String { matiere.ifBlank(text.ifBlank(typeCours)) }

    private enum CodingKeys: String, CodingKey {
        case id, text, matiere, codeMatiere, typeCours
        case startDate = "start_date"
        case endDate = "end_date"
        case color, prof, salle, groupe, classe, isModifie, isAnnule, contenuDeSeance, devoirAFaire
    }
}

struct Courses: Decodable, Sendable {
    @OrDefault var courses: [Course] = []
}

// MARK: - Notes

struct Teacher: Decodable, Equatable, Hashable, Sendable {
    @LooseString var nom: String = ""
}

struct Appreciation: Decodable, Equatable, Hashable, Sendable {
    @LooseString var appreciation: String = ""
}

struct Discipline: Decodable, Equatable, Hashable, Sendable {
    @LooseString var id: String = ""
    @LooseString var codeMatiere: String = ""
    @LooseString var codeSousMatiere: String = ""
    @LooseString var discipline: String = ""
    @LooseBool var groupeMatiere: Bool = false
    @LooseBool var sousMatiere: Bool = false
    @LooseString var coef: String = ""
    @LooseString var effectif: String = ""
    @LooseString var rang: String = ""
    @LooseString var moyenneClasse: String = ""
    @LooseString var moyenneMin: String = ""
    @LooseString var moyenneMax: String = ""
    @OrDefault var professeurs: [Teacher] = []
    @OrDefault var appreciations: [Appreciation] = []
}

struct PeriodSubjects: Decodable, Equatable, Hashable, Sendable {
    @LooseString var nomPP: String = ""
    @LooseString var appreciationPP: String = ""
    @OrDefault var disciplines: [Discipline] = []
}

extension PeriodSubjects: HasDefault {
    static var fallback: PeriodSubjects { PeriodSubjects() }
}

struct RawPeriod: Decodable, Equatable, Hashable, Sendable {
    @LooseString var codePeriode: String = ""
    @LooseString var periode: String = ""
    @LooseBool var annuel: Bool = false
    @LooseString var dateDebut: String = ""
    @LooseString var dateFin: String = ""
    @LooseBool var examenBlanc: Bool = false
    @OrDefault var ensembleMatieres: PeriodSubjects = PeriodSubjects()
}

struct RawSkill: Decodable, Equatable, Hashable, Sendable {
    @LooseString var idElemProg: String = ""
    @LooseString var libelleCompetence: String = ""
    @LooseString var descriptif: String = ""
    @LooseString var valeur: String = ""
}

struct RawGrade: Decodable, Equatable, Hashable, Sendable {
    @LooseString var id: String = ""
    @LooseString var devoir: String = ""
    @LooseString var codePeriode: String = ""
    @LooseString var codeMatiere: String = ""
    @LooseString var codeSousMatiere: String = ""
    @LooseString var libelleMatiere: String = ""
    @LooseString var typeDevoir: String = ""
    @LooseString var commentaire: String = ""
    @LooseString var uncSujet: String = ""
    @LooseString var uncCorrige: String = ""
    @LooseString var coef: String = ""
    @LooseString var noteSur: String = ""
    @LooseString var valeur: String = ""
    @LooseBool var nonSignificatif: Bool = false
    @LooseString var date: String = ""
    @LooseString var dateSaisie: String = ""
    @LooseString var moyenneClasse: String = ""
    @LooseString var minClasse: String = ""
    @LooseString var maxClasse: String = ""
    @OrDefault var elementsProgramme: [RawSkill] = []
}

struct GradeSettings: Decodable, Equatable, Hashable, Sendable {
    @LooseBool var moyenneMin: Bool = false
    @LooseBool var moyenneMax: Bool = false
    @LooseBool var coefficientNote: Bool = false
    @LooseBool var moyenneRang: Bool = false
}

extension GradeSettings: HasDefault {
    static var fallback: GradeSettings { GradeSettings() }
}

struct RawGrades: Decodable, Equatable, Sendable {
    @OrDefault var periodes: [RawPeriod] = []
    @OrDefault var notes: [RawGrade] = []
    @OrDefault var parametrage: GradeSettings = GradeSettings()
}

struct StoredSkill: Decodable, Equatable, Hashable, Sendable {
    let id: String
    let name: String
    var level: Int?
}

/// Note enregistrée par la synchronisation : repli quand l'école ne répond pas.
struct StoredGrade: Decodable, Equatable, Hashable, Sendable {
    let ref: String
    let subject: String
    var title: String?
    var date: String?
    var value: String?
    var outOf: String?
    var coef: String?
    var classAvg: String?
    @OrDefault var skills: [StoredSkill] = []
}

struct StoredGrades: Decodable, Sendable {
    @OrDefault var grades: [StoredGrade] = []
}

struct GradeGoal: Decodable, Equatable, Hashable, Sendable {
    let period: String
    let subject: String
    /// Moyenne visée, toujours sur 20.
    var target: Double
    var coef: Double
    var tests: Int?
}

struct GradeGoals: Decodable, Sendable {
    @OrDefault var goals: [GradeGoal] = []
}

// MARK: - Messagerie

struct Person: Decodable, Equatable, Hashable, Sendable {
    @LooseInt var id: Int = 0
    @LooseString var name: String = ""
    @LooseString var nom: String = ""
    @LooseString var prenom: String = ""
    @LooseString var civilite: String = ""
    @LooseString var role: String = ""

    var label: String { [civilite, prenom, nom].filter { !$0.isBlank }.joined(separator: " ").ifBlank(name) }
}

struct SchoolMessage: Decodable, Equatable, Hashable, Identifiable, Sendable {
    @LooseInt var id: Int = 0
    @LooseTrue var read: Bool = true
    @LooseInt var idClasseur: Int = 0
    @LooseBool var canAnswer: Bool = false
    @LooseString var subject: String = ""
    @LooseString var date: String = ""
    @ObjectOrNil var from: Person? = nil
    @OrDefault var to: [Person] = []
    @OrDefault var files: [SchoolDocument] = []
    @LooseString var content: String = ""
}

struct MessageFolder: Decodable, Equatable, Hashable, Identifiable, Sendable {
    @LooseInt var id: Int = 0
    @LooseString var libelle: String = ""
}

struct MessageLists: Decodable, Equatable, Sendable {
    @OrDefault var received: [SchoolMessage] = []
    @OrDefault var sent: [SchoolMessage] = []
    @OrDefault var archived: [SchoolMessage] = []
    @OrDefault var draft: [SchoolMessage] = []
}

extension MessageLists: HasDefault {
    static var fallback: MessageLists { MessageLists() }
}

struct SchoolMessages: Decodable, Equatable, Sendable {
    @OrDefault var classeurs: [MessageFolder] = []
    @OrDefault var messages: MessageLists = MessageLists()
}

struct CreatedFolder: Decodable, Sendable {
    let folder: MessageFolder
}

struct Recipient: Decodable, Equatable, Hashable, Sendable {
    let type: String
    let id: Int
    let name: String
    var detail: String?

    var key: String { "\(type)-\(id)" }
}

struct Recipients: Decodable, Sendable {
    @OrDefault var recipients: [Recipient] = []
}

// MARK: - Vie scolaire et documents

struct SchoolLifeItem: Decodable, Equatable, Hashable, Sendable {
    @LooseString var id: String = ""
    @LooseString var typeElement: String = ""
    @LooseString var date: String = ""
    @LooseString var displayDate: String = ""
    @LooseString var libelle: String = ""
    @LooseString var motif: String = ""
    @LooseBool var justifie: Bool = false
    @LooseString var commentaire: String = ""
    @LooseString var aFaire: String = ""
    @LooseString var par: String = ""
}

struct SchoolLife: Decodable, Equatable, Sendable {
    @OrDefault var absencesRetards: [SchoolLifeItem] = []
    @OrDefault var sanctionsEncouragements: [SchoolLifeItem] = []
}

struct SchoolDocuments: Decodable, Equatable, Sendable {
    @OrDefault var administratifs: [SchoolDocument] = []
    @OrDefault var notes: [SchoolDocument] = []
    @OrDefault var viescolaire: [SchoolDocument] = []
    @OrDefault var entreprises: [SchoolDocument] = []
    @OrDefault var factures: [SchoolDocument] = []
}
