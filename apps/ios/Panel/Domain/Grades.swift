import Foundation

/*
 * Tri et moyennes des notes, portés d'Ecole Directe Plus (MIT, Copyright (c) 2024 Magic-Fish) : `gradesStore.js` et
 * `gradesTools.js`. Les nombres doivent rester identiques à ceux du site.
 */

enum Badge: String, CaseIterable, Sendable {
    case star, bestStudent, greatStudent, stonks, keepOnFire, meh

    var label: String {
        switch self {
        case .star: "La note parfaite"
        case .bestStudent: "Meilleure note"
        case .greatStudent: "Au-dessus de la classe"
        case .stonks: "En progression"
        case .keepOnFire: "Série"
        case .meh: "Régularité"
        }
    }

    var description: String {
        switch self {
        case .star: "Obtenir la note maximale"
        case .bestStudent: "Obtenir la meilleure note de la classe"
        case .greatStudent: "Obtenir une note supérieure à la moyenne de la classe"
        case .stonks: "Obtenir une note supérieure à sa moyenne dans la matière"
        case .keepOnFire: "Augmenter ou maintenir sa moyenne"
        case .meh: "Obtenir une note égale à sa moyenne dans la matière"
        }
    }
}

enum Streak: String, Sendable {
    case none, kept, broken
}

struct Skill: Equatable, Hashable, Sendable {
    static let levels = ["Non atteint", "Partiellement atteint", "Atteint", "Dépassé"]

    let id: String
    let name: String
    let description: String
    let level: Int?

    var label: String { level.map { Self.levels[$0 - 1] } ?? "Non évaluée" }
}

struct Grade: Equatable, Hashable, Identifiable, Sendable {
    let id: String
    let name: String
    var type = ""
    let subjectKey: String
    let subjectName: String
    /// Nil si la note n'est pas un nombre ; `mark` dit alors pourquoi (Abs, Disp, NE, EA, Comp).
    let value: Double?
    var mark: String?
    var scale = 20.0
    var coef = 1.0
    var date: Day?
    var entryDate: Day?
    var classAverage: Double?
    var classMin: Double?
    var classMax: Double?
    var isSignificant = true
    var streak = Streak.none
    /// Sans doublon, dans l'ordre de `Badge`.
    var badges: [Badge] = []
    var skills: [Skill] = []
    var comment = ""
    var subjectFile = ""
    var correctionFile = ""
    /// Fausse pour une note simulée.
    var isReal = true

    var label: String { value.map(fmtGrade) ?? mark ?? "N/A" }
}

struct Subject: Equatable, Hashable, Identifiable, Sendable {
    let key: String
    let name: String
    var coef = 1.0
    var isCategory = false
    /// Matière principale d'une sous-matière (« Français - Écrit »).
    var parentKey: String?
    var teachers: [String] = []
    var appreciations: [String] = []
    var rank = ""
    var size = ""
    var average: Double?
    var classAverage: Double?
    var minAverage: Double?
    var maxAverage: Double?
    var grades: [Grade] = []
    var streak = 0
    /// Retirée du calcul des moyennes par l'utilisateur.
    var excluded = false

    var id: String { key }
}

extension [Subject] {
    /// Matière de cette clé : `period.subjects["MATHS"]`.
    subscript(key: String) -> Subject? { first(where: { $0.key == key }) }
}

struct HistoryPoint: Equatable, Hashable, Sendable {
    let date: Day?
    let average: Double?
    let classAverage: Double?
}

struct Period: Equatable, Hashable, Identifiable, Sendable {
    let key: String
    let name: String
    let start: Day?
    let end: Day?
    var headTeacher = ""
    var headTeacherAppreciation = ""
    var isMockExam = false
    /// Dans l'ordre de l'école, une seule par clé.
    var subjects: [Subject] = []
    var generalAverage: Double?
    var classGeneralAverage: Double?
    var streak = 0
    var maxStreak = 0
    var history: [HistoryPoint] = []

    var id: String { key }

    /// Notes de la période, de la plus récente à la plus ancienne.
    var grades: [Grade] {
        let all: [Grade] = subjects.flatMap(\.grades)
        return all.sorted { ($0.date?.number ?? Int.min) > ($1.date?.number ?? Int.min) }
    }
}

struct GradeBook: Equatable, Sendable {
    let periods: [Period]
    let defaultPeriod: String?
    let lastGrades: [Grade]
    let badges: [Badge: Int]
    let settings: GradeSettings

    func period(_ key: String?) -> Period? {
        periods.first(where: { $0.key == key }) ?? periods.first(where: { $0.key == defaultPeriod })
    }
}

/// Note ajoutée par l'utilisateur pour voir son effet ; jamais envoyée.
struct SimulatedGrade: Equatable, Hashable, Identifiable, Sendable {
    let id: String
    let period: String
    let subject: String
    let name: String
    let value: Double
    let scale: Double
    let coef: Double
}

func excludedKey(_ period: String, _ subject: String) -> String { "\(period):\(subject)" }

func fmtGrade(_ value: Double) -> String {
    let rounded = halfUp(value * 100) / 100
    if rounded.truncatingRemainder(dividingBy: 1) == 0 { return String(Int(rounded)) }
    return String(rounded).replacing(".", with: ",")
}

func fmtAverage(_ value: Double?) -> String { value.map(fmtGrade) ?? "N/A" }

/// `Math.round` : une demie monte toujours. Un résultat infini (note sur zéro) est borné, pour rester un entier.
private func halfUp(_ value: Double) -> Double {
    if value.isNaN { return 0 }
    let low = value.rounded(.down)
    let rounded = value - low >= 0.5 ? low + 1 : low
    let limit = Double(Int.max)
    return min(max(rounded, -limit), limit)
}

// MARK: - Moyennes

private struct Weighted {
    let value: Double?
    let coef: Double
    var scale = 20.0
}

private func rawAverage(_ list: [Weighted]) -> Double? {
    var count = 0
    var coefs = 0.0
    var simple = 0.0
    var weighted = 0.0
    for item in list {
        guard let value = item.value else { continue }
        let onTwenty = value * 20 / item.scale
        count += 1
        coefs += item.coef
        simple += onTwenty
        weighted += onTwenty * item.coef
    }
    if count == 0 { return nil }
    // Tous les coefficients à zéro : moyenne simple.
    if coefs == 0 { return simple / Double(count) }
    let average = weighted / coefs
    return coefs > 0 && average.isFinite ? average : nil
}

private func roundedAverage(_ list: [Weighted]) -> Double? { rawAverage(list).map { halfUp($0 * 100) / 100 } }

func averageOf(_ grades: [Grade]) -> Double? {
    let counted = grades.filter(\.isSignificant)
    return roundedAverage(counted.map { Weighted(value: $0.value, coef: $0.coef, scale: $0.scale) })
}

private func classAverageOf(_ grades: [Grade]) -> Double? {
    let counted = grades.filter(\.isSignificant)
    let average = rawAverage(counted.map { Weighted(value: $0.classAverage, coef: $0.coef, scale: $0.scale) })
    return average.map { ($0 * 100).rounded(.up) / 100 }
}

private func subSubjectCoefs(_ subjects: [Subject], _ parent: String) -> Double {
    let children = subjects.filter { $0.key != parent && $0.key.contains(parent) }
    return children.reduce(0.0) { $0 + $1.coef }
}

private func generalAverageOf(_ subjects: [Subject], _ value: KeyPath<Subject, Double?>) -> Double? {
    let counted = subjects.filter { !$0.isCategory && !$0.excluded }
    return roundedAverage(counted.map { subject -> Weighted in
        var factor = 1.0
        if let parent = subject.parentKey {
            let sum = subSubjectCoefs(subjects, parent)
            factor = sum == 0 ? 0 : subject.coef / sum
        }
        return Weighted(value: subject[keyPath: value], coef: subject.coef * factor)
    })
}

private func categoryAverage(_ subjects: [Subject], _ category: Subject) -> Double? {
    let after: ArraySlice<Subject> = subjects.drop(while: { $0.key != category.key }).dropFirst()
    let counted = after.prefix(while: { !$0.isCategory }).filter { !$0.excluded }
    return roundedAverage(counted.map { subject -> Weighted in
        var factor = 1.0
        if let parent = subject.parentKey {
            let sum = subSubjectCoefs(subjects, parent)
            factor = sum == 0 ? 0 : (subjects[parent]?.coef ?? 1) / sum
        }
        return Weighted(value: subject.average, coef: subject.coef * factor)
    })
}

private func withCategoryAverages(_ subjects: [Subject]) -> [Subject] {
    subjects.map { subject -> Subject in
        guard subject.isCategory else { return subject }
        var category = subject
        category.average = categoryAverage(subjects, subject)
        return category
    }
}

// MARK: - Lecture des réponses de l'école

private let marks = ["Abs", "Disp", "NE", "EA"]

private func leadingNumber(_ value: String) -> Double? {
    let match = value.replacing(",", with: ".").prefixMatch(of: /\s*([-+]?\d*\.?\d+)/)
    return match.flatMap { Double($0.output.1) }
}

/// Remplace l'élément de même clé à sa place, sinon l'ajoute à la fin.
private func put<Item>(_ item: Item, in list: inout [Item], by key: KeyPath<Item, String>) {
    if let index = list.firstIndex(where: { $0[keyPath: key] == item[keyPath: key] }) {
        list[index] = item
    } else {
        list.append(item)
    }
}

private func skillOf(_ raw: RawSkill) -> Skill {
    let level = Int(raw.valeur.trimmed).flatMap { (1...Skill.levels.count).contains($0) ? $0 : nil }
    return Skill(id: raw.idElemProg, name: raw.libelleCompetence, description: raw.descriptif, level: level)
}

private func subjectOf(_ raw: Discipline, category: Int, period: String, excluded: Set<String>) -> Subject {
    let key = raw.groupeMatiere ? "category\(category)" : raw.codeMatiere + raw.codeSousMatiere
    let name = if raw.sousMatiere {
        "\(raw.codeMatiere) - \(raw.codeSousMatiere)"
    } else {
        raw.discipline.replacing(". ", with: ".", maxReplacements: 1).replacing(".", with: ". ", maxReplacements: 1)
    }
    return Subject(
        key: key,
        name: name,
        coef: leadingNumber(raw.coef) ?? 0,
        isCategory: raw.groupeMatiere,
        parentKey: raw.sousMatiere ? raw.codeMatiere : nil,
        teachers: raw.professeurs.map(\.nom).filter { !$0.isBlank },
        appreciations: raw.appreciations.map(\.appreciation).filter { !$0.isBlank },
        rank: raw.rang,
        size: raw.effectif,
        classAverage: leadingNumber(raw.moyenneClasse),
        minAverage: leadingNumber(raw.moyenneMin),
        maxAverage: leadingNumber(raw.moyenneMax),
        excluded: !raw.groupeMatiere && excluded.contains(excludedKey(period, key))
    )
}

private func gradeOf(_ raw: RawGrade, subjectKey: String) -> Grade {
    let mark: String? = marks.first(where: { raw.valeur.contains($0) }) ?? (raw.valeur.isEmpty ? "Comp" : nil)
    return Grade(
        id: raw.id,
        name: raw.devoir,
        type: raw.typeDevoir,
        subjectKey: subjectKey,
        subjectName: raw.libelleMatiere,
        value: mark == nil ? leadingNumber(raw.valeur) : nil,
        mark: mark,
        scale: leadingNumber(raw.noteSur) ?? 20,
        coef: leadingNumber(raw.coef) ?? 1,
        date: dateOf(raw.date),
        entryDate: dateOf(raw.dateSaisie),
        classAverage: leadingNumber(raw.moyenneClasse),
        classMin: leadingNumber(raw.minClasse),
        classMax: leadingNumber(raw.maxClasse),
        isSignificant: !raw.nonSignificatif,
        skills: raw.elementsProgramme.map(skillOf),
        comment: raw.commentaire,
        subjectFile: raw.uncSujet,
        correctionFile: raw.uncCorrige
    )
}

private func periodOf(_ raw: RawPeriod, excluded: Set<String>) -> Period {
    var subjects: [Subject] = []
    var categories = 0
    for discipline in raw.ensembleMatieres.disciplines {
        let subject = subjectOf(discipline, category: categories, period: raw.codePeriode, excluded: excluded)
        if subject.isCategory { categories += 1 }
        put(subject, in: &subjects, by: \.key)
    }
    return Period(
        key: raw.codePeriode,
        name: raw.periode,
        start: dateOf(raw.dateDebut),
        end: dateOf(raw.dateFin),
        headTeacher: raw.ensembleMatieres.nomPP,
        headTeacherAppreciation: raw.ensembleMatieres.appreciationPP,
        isMockExam: raw.examenBlanc,
        subjects: subjects
    )
}

/// Badges d'une note ; `before` est la moyenne de la matière avant elle.
private func badgesOf(_ grade: Grade, before: Double?) -> [Badge] {
    guard let value = grade.value else { return [] }
    let onTwenty = value / grade.scale * 20
    var badges: [Badge] = []
    if value == grade.scale { badges.append(.star) }
    if let best = grade.classMax, value == best { badges.append(.bestStudent) }
    if let average = grade.classAverage, value > average { badges.append(.greatStudent) }
    if let before, onTwenty > before { badges.append(.stonks) }
    if grade.streak == .kept { badges.append(.keepOnFire) }
    if let before, onTwenty == before { badges.append(.meh) }
    return badges
}

private extension Period {
    func adding(_ raw: RawGrade) -> Period {
        let key = raw.codeMatiere + raw.codeSousMatiere
        // Matière absente de la période (changement d'année) : recréée d'après la note.
        let subject = subjects[key] ?? Subject(key: key, name: raw.libelleMatiere.ifBlank(key), average: 20)
        var grade = gradeOf(raw, subjectKey: key)
        let average = averageOf(subject.grades + [grade])
        let hasReference = subject.grades.contains(where: \.isSignificant)
        let reference: Double? = hasReference ? subject.average : generalAverage ?? 10
        var kept = false
        if grade.value != nil, grade.isSignificant, let reference, let average { kept = reference <= average }
        let broken = !kept && grade.isSignificant && grade.mark == nil
        grade.streak = kept ? .kept : .none
        grade.badges = badgesOf(grade, before: subject.average)

        var updated = subject
        if kept {
            updated.streak += 1
        } else if broken {
            updated.streak = 0
            for index in updated.grades.indices where updated.grades[index].streak == .kept {
                updated.grades[index].streak = .broken
            }
        }
        updated.grades.append(grade)
        updated.average = average
        updated.classAverage = classAverageOf(updated.grades)

        var period = self
        put(updated, in: &period.subjects, by: \.key)
        period.subjects = withCategoryAverages(period.subjects)
        let general = generalAverageOf(period.subjects, \.average)
        let classGeneral = generalAverageOf(period.subjects, \.classAverage)
        period.generalAverage = general
        period.classGeneralAverage = classGeneral
        if kept {
            period.streak += 1
        } else if broken {
            period.streak -= subject.streak
        }
        period.maxStreak = max(maxStreak, period.streak)
        period.history.append(HistoryPoint(date: grade.date, average: general, classAverage: classGeneral))
        return period
    }

    func simulating(_ simulated: [SimulatedGrade]) -> Period {
        let added = simulated.filter { $0.period == key && subjects[$0.subject] != nil }
        if added.isEmpty { return self }
        var period = self
        for (index, subject) in subjects.enumerated() {
            let extra = added.filter { $0.subject == subject.key }
            if extra.isEmpty { continue }
            let grades: [Grade] = subject.grades + extra.map { grade -> Grade in
                Grade(
                    id: grade.id,
                    name: grade.name,
                    subjectKey: subject.key,
                    subjectName: subject.name,
                    value: grade.value,
                    scale: grade.scale,
                    coef: grade.coef,
                    date: PanelClock.today(defaultZone),
                    isReal: false
                )
            }
            period.subjects[index].grades = grades
            period.subjects[index].average = averageOf(grades)
        }
        period.subjects = withCategoryAverages(period.subjects)
        period.generalAverage = generalAverageOf(period.subjects, \.average)
        return period
    }
}

/// Toutes les périodes, triées et calculées, avec les matières retirées et les notes simulées de l'utilisateur.
func gradeBook(_ raw: RawGrades, excluded: Set<String> = [], simulated: [SimulatedGrade] = []) -> GradeBook {
    let source = attachToPeriods(raw)
    var periods: [Period] = []
    for period in source.periodes { put(periodOf(period, excluded: excluded), in: &periods, by: \.key) }
    for grade in source.notes {
        guard let index = periodIndex(grade.codePeriode, periods) else { continue }
        periods[index] = periods[index].adding(grade)
    }
    // Périodes vides et examens blancs retirés ; en début d'année, la première reste affichée.
    var shown = periods.filter { period in
        !period.isMockExam && period.subjects.contains(where: { !$0.grades.isEmpty })
    }
    if shown.isEmpty { shown = Array(periods.prefix(1)) }
    let now = PanelClock.now()
    let ends: [Day] = shown.compactMap(\.end)
    let past = ends.filter { now > $0.start(in: .gmt) }.count
    let all: [Grade] = periods.flatMap { period in period.subjects.flatMap(\.grades) }
    let byEntry = all.sorted { ($0.entryDate?.number ?? Int.min) < ($1.entryDate?.number ?? Int.min) }
    let lastGrades: [Grade] = byEntry.suffix(3).reversed()
    var badges: [Badge: Int] = [:]
    for badge in Badge.allCases { badges[badge] = all.filter { $0.badges.contains(badge) }.count }
    return GradeBook(
        periods: shown.map { $0.simulating(simulated) },
        defaultPeriod: shown.isEmpty ? nil : shown[min(past, shown.count - 1)].key,
        lastGrades: lastGrades,
        badges: badges,
        settings: raw.parametrage
    )
}

/// Un examen blanc compte dans la période à laquelle il se rattache (« A001X001 » → « A001 »).
private func periodIndex(_ code: String, _ periods: [Period]) -> Int? {
    guard let index = periods.firstIndex(where: { $0.key == code }) else { return nil }
    if !periods[index].isMockExam { return index }
    let parent = String(code.prefix(4))
    return periods.firstIndex(where: { $0.key == parent }) ?? (index > 0 ? index - 1 : nil)
}

// MARK: - Périodes : apps/web/src/edp/adapter.ts

struct PeriodInfo: Equatable, Hashable, Sendable {
    let code: String
    let name: String
    let start: Day
    let end: Day
}

func periodsOf(_ raw: RawGrades) -> [PeriodInfo] {
    let periods = raw.periodes.compactMap { period -> PeriodInfo? in
        guard !period.annuel, !period.examenBlanc, !period.codePeriode.isEmpty,
              let start = dateOf(period.dateDebut), let end = dateOf(period.dateFin)
        else { return nil }
        return PeriodInfo(code: period.codePeriode, name: period.periode, start: start, end: end)
    }
    return periods.sorted { $0.start < $1.start }
}

/// Période qui contient cette date, sinon la plus proche avant, sinon la première.
func periodForDate(_ date: Day?, _ periods: [PeriodInfo]) -> PeriodInfo? {
    guard let date else { return periods.first }
    return periods.first(where: { $0.start <= date && date <= $0.end })
        ?? periods.last(where: { $0.end < date })
        ?? periods.first
}

/// Notes dont la période est inconnue (supprimée, code vide) : rattachées par leur date.
private func attachToPeriods(_ raw: RawGrades) -> RawGrades {
    let known = Set(raw.periodes.map(\.codePeriode))
    if raw.notes.allSatisfy({ known.contains($0.codePeriode) }) { return raw }
    let periods = periodsOf(raw)
    var attached = raw
    attached.notes = raw.notes.map { note -> RawGrade in
        if known.contains(note.codePeriode) { return note }
        guard let period = periodForDate(dateOf(note.date), periods) else { return note }
        var moved = note
        moved.codePeriode = period.code
        return moved
    }
    return attached
}

/// Code stable d'une matière, sans accents.
func subjectCode(_ subject: String) -> String {
    let decomposed = subject.decomposedStringWithCanonicalMapping.unicodeScalars
    let letters: String.UnicodeScalarView = decomposed.filter { $0.properties.generalCategory != .nonspacingMark }
    let words = String(letters).uppercased().unicodeScalars.split(whereSeparator: { !isCodeScalar($0) })
    return words.map { String($0) }.joined(separator: "_")
}

private func isCodeScalar(_ scalar: Unicode.Scalar) -> Bool {
    ("A"..."Z").contains(scalar) || ("0"..."9").contains(scalar)
}

/// Notes enregistrées par la synchronisation, au format de l'école, dans les vraies périodes si elles sont connues.
func rawFromStored(_ list: [StoredGrade], periods: [PeriodInfo] = []) -> RawGrades {
    var seen = Set<String>()
    let distinct: [String] = list.map(\.subject).filter { seen.insert($0).inserted }
    let names = distinct.sorted { $0.lowercased().utf16.lexicographicallyPrecedes($1.lowercased().utf16) }
    let disciplines = names.map { Discipline(codeMatiere: subjectCode($0), discipline: $0, coef: "1") }
    let today = PanelClock.today(defaultZone).description
    var shown = periods
    if shown.isEmpty {
        let dates = list.compactMap(\.date)
        // Date illisible : avant toutes les autres, et relue comme absente par `dateOf`.
        let start = dateOf(dates.min() ?? today) ?? Day(-9999, 1, 1)
        let end = dateOf(dates.max() ?? today) ?? start
        shown = [PeriodInfo(code: "ANNEE", name: "Année", start: start, end: end)]
    }
    return RawGrades(
        periodes: shown.map { period -> RawPeriod in
            RawPeriod(
                codePeriode: period.code,
                periode: period.name,
                dateDebut: period.start.description,
                dateFin: period.end.description,
                ensembleMatieres: PeriodSubjects(disciplines: disciplines)
            )
        },
        notes: list.map { rawGrade($0, periods: shown, today: today) },
        parametrage: GradeSettings(coefficientNote: true)
    )
}

private func rawGrade(_ grade: StoredGrade, periods: [PeriodInfo], today: String) -> RawGrade {
    RawGrade(
        id: grade.ref,
        devoir: grade.title?.trimmed.nonEmpty ?? grade.subject,
        codePeriode: periodForDate(grade.date.flatMap { dateOf($0) }, periods)?.code ?? "",
        codeMatiere: subjectCode(grade.subject),
        libelleMatiere: grade.subject,
        coef: grade.coef ?? "1",
        noteSur: grade.outOf ?? "20",
        valeur: grade.value?.nonBlank ?? (grade.skills.isEmpty ? "NE" : ""),
        date: grade.date ?? today,
        dateSaisie: grade.date ?? today,
        moyenneClasse: grade.classAvg ?? "",
        elementsProgramme: grade.skills.map { skill -> RawSkill in
            let level = skill.level.map { String($0) } ?? ""
            return RawSkill(idElemProg: skill.id, libelleCompetence: skill.name, valeur: level)
        }
    )
}
