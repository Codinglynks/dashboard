import SwiftUI

/// Détail d'une note.
struct GradeSheet: View {
    private struct Fact: Identifiable {
        let label: String
        let value: String?
        var id: String { label }
    }

    @Environment(AppContainer.self) private var container
    @Environment(\.dismiss) private var dismiss
    let grade: Grade
    /// Retire une note simulée.
    var onForget: (() -> Void)?

    init(_ grade: Grade, onForget: (() -> Void)? = nil) {
        self.grade = grade
        self.onForget = onForget
    }

    private var facts: [Fact] {
        [
            Fact(label: "Date", value: grade.date.map { capitalized(fmtDayLong($0)) }),
            Fact(label: "Saisie", value: grade.entryDate.map { capitalized(fmtDayLong($0)) }),
            Fact(label: "Note la plus basse", value: grade.classMin.map { fmtGrade($0) }),
            Fact(label: "Note la plus haute", value: grade.classMax.map { fmtGrade($0) }),
        ].filter { $0.value != nil }
    }

    private var files: [SchoolDocument] {
        [
            grade.subjectFile.nonBlank.map { SchoolDocument(id: $0, libelle: "Sujet", type: "NODEVOIR") },
            grade.correctionFile.nonBlank.map { SchoolDocument(id: $0, libelle: "Corrigé", type: "NODEVOIR") },
        ].compactMap(\.self)
    }

    var body: some View {
        SheetPage(subjectTitle(grade.subjectName)) {
            List {
                Section { summary }
                details
                if let onForget {
                    Section {
                        Button("Retirer cette note simulée", systemImage: "trash", role: .destructive) {
                            onForget()
                            dismiss()
                        }
                    }
                }
            }
        }
        .previewsFiles()
        .presentationDetents([.medium, .large])
    }

    private var summary: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(grade.name).font(.title3.weight(.semibold)).accessibilityAddTraits(.isHeader)
            HStack(alignment: .lastTextBaseline, spacing: 16) {
                GradeText(grade, scaleFont: .title2)
                    .font(.system(.largeTitle, design: .rounded, weight: .bold))
                    .frame(maxWidth: .infinity, alignment: .leading)
                if let average = grade.classAverage {
                    VStack(alignment: .trailing, spacing: 0) {
                        Text(fmtGrade(average)).font(.title2.weight(.semibold)).monospacedDigit()
                        Text("Classe").font(.footnote).foregroundStyle(.secondary)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
            if let phrase = gradePhrase(grade, container.planner.state.today) {
                Text(phrase).foregroundStyle(.secondary)
            }
            tags
        }
        .padding(.vertical, 4)
    }

    private var tags: some View {
        FlowLayout {
            Tag("Coefficient \(fmtGrade(grade.coef))", color: .accentColor)
            if let type = grade.type.nonBlank { Tag(type, color: .accentColor) }
            if !grade.isSignificant { Tag("Non significative") }
            if !grade.isReal { Tag("Simulée", color: .orange) }
        }
    }

    @ViewBuilder private var details: some View {
        if !facts.isEmpty {
            Section { ForEach(facts) { LabeledContent($0.label, value: $0.value ?? "") } }
        }
        if let comment = grade.comment.nonBlank {
            Section("Commentaire") { Text(comment).textSelection(.enabled) }
        }
        if !grade.badges.isEmpty {
            Section("Points forts") { ForEach(grade.badges, id: \.self) { BadgeRow(badge: $0) } }
        }
        if !grade.skills.isEmpty {
            Section("Compétences") {
                ForEach(Array(grade.skills.enumerated()), id: \.offset) { _, skill in SkillRow(skill: skill) }
            }
        }
        if !files.isEmpty {
            Section("Documents") {
                ForEach(files, id: \.self) { SchoolFileRow(file: $0, homework: Int(grade.id)) }
            }
        }
    }
}

/// Niveau d'une compétence, en points et en toutes lettres.
private struct SkillRow: View {
    let skill: Skill

    var body: some View {
        HStack(spacing: 12) {
            RowText(skill.name.ifBlank(skill.description), text: skill.label, titleLines: 5)
            HStack(spacing: 4) {
                ForEach(0..<4, id: \.self) { index in
                    Circle().fill(color(index)).frame(width: 10, height: 10)
                }
            }
            .accessibilityHidden(true)
        }
        .accessibilityElement(children: .combine)
    }

    private func color(_ index: Int) -> Color {
        index < (skill.level ?? 0) ? Color.accentColor : Color(.tertiarySystemFill)
    }
}
