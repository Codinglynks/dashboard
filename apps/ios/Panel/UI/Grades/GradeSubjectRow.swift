import SwiftUI

/// Matière d'une période : moyenne, notes, objectif et appréciations.
struct GradeSubjectRow: View {
    @Environment(\.user) private var user
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .title3) private var tileWidth: CGFloat = 64
    let subject: Subject
    let showsRank: Bool
    let goal: GradeGoal?
    /// Les objectifs sont lus : ils peuvent être changés.
    let canAim: Bool
    let onOpen: (GradeWindow) -> Void
    let onToggle: () -> Void

    private var grades: [Grade] {
        subject.grades.sorted { ($0.date?.number ?? Int.min) < ($1.date?.number ?? Int.min) }
    }

    private var details: String {
        [
            subject.classAverage.map { "Classe : \(fmtGrade($0))" },
            "coef. \(fmtGrade(subject.coef))",
            showsRank ? subject.rank.nonBlank.map { "rang \($0)/\(subject.size)" } : nil,
        ].compactMap(\.self).joined(separator: " • ")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            header
            if !grades.isEmpty {
                FlowLayout(lineSpacing: 0) {
                    ForEach(grades) { grade in GradeChip(grade: grade) { onOpen(.grade(grade)) } }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            if let goal { goalText(goal) }
            ForEach(Array(subject.appreciations.enumerated()), id: \.offset) { _, text in
                Text(text).font(.subheadline)
            }
        }
        .padding(.vertical, 4)
        .contextMenu { actions }
    }

    private var header: some View {
        let isLarge = typeSize.isAccessibilitySize
        let layout = isLarge ? AnyLayout(VStackLayout(alignment: .leading)) : AnyLayout(HStackLayout(spacing: 12))
        return HStack(alignment: isLarge ? .top : .center, spacing: 8) {
            layout {
                average
                names
            }
            .opacity(subject.excluded ? 0.5 : 1)
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
            menu
        }
    }

    private var average: some View {
        Text(fmtAverage(subject.average))
            .font(.title3.weight(.semibold))
            .monospacedDigit()
            .contentTransition(.numericText())
            .lineLimit(1)
            .padding(.horizontal, 8)
            .padding(.vertical, 8)
            .frame(minWidth: tileWidth)
            .background(subjectColor(subject.name).opacity(0.2), in: .rect(cornerRadius: 12))
    }

    private var names: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 6) {
                Text(subjectTitle(subject.name)).font(.headline).lineLimit(typeSize.isAccessibilitySize ? 4 : 2)
                if subject.excluded {
                    Image(systemName: "eye.slash").font(.footnote).accessibilityLabel("Retirée de la moyenne")
                }
            }
            Text(details).font(.subheadline).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var menu: some View {
        Menu {
            actions
        } label: {
            Image(systemName: "ellipsis.circle").font(.title3).frame(minWidth: 44, minHeight: 44).contentShape(.rect)
        }
        .menuStyle(.button)
        .buttonStyle(.borderless)
        .accessibilityLabel("Actions : \(subject.name)")
    }

    @ViewBuilder private var actions: some View {
        Button("Simuler une note", systemImage: "plus") { onOpen(.simulation(subject)) }
        if canAim {
            Button("Objectif de moyenne", systemImage: "flag") { onOpen(.goal(subject)) }
        }
        if subject.excluded {
            Button("Compter dans la moyenne", systemImage: "eye", action: onToggle)
        } else {
            Button("Retirer de la moyenne", systemImage: "eye.slash", action: onToggle)
        }
    }

    private func goalText(_ goal: GradeGoal) -> some View {
        let plan = planGoal(
            subject.grades, target: goal.target, coef: goal.coef, tests: goal.tests, maxGrade: user.goalMaxGrade
        )
        let color = plan.result == .impossible ? Color.red : Color.secondary
        return Label(goalLabel(goal, plan), systemImage: "flag.fill")
            .font(.footnote.weight(.medium))
            .foregroundStyle(color)
    }
}

/// Note d'une matière, qui s'ouvre au toucher.
private struct GradeChip: View {
    let grade: Grade
    let onOpen: () -> Void

    var body: some View {
        Button(action: onOpen) {
            HStack(spacing: 4) {
                GradeText(grade)
                if grade.coef != 1 {
                    Text("×\(fmtGrade(grade.coef))").font(.caption).foregroundStyle(.secondary)
                }
                if let badge = grade.badges.first {
                    Image(systemName: badge.icon)
                        .font(.caption)
                        .foregroundStyle(badge.color)
                        .accessibilityLabel(badge.label)
                }
            }
            .opacity(grade.isSignificant ? 1 : 0.6)
            .padding(.horizontal, 12)
            .frame(minHeight: 36)
            .background(background, in: .rect(cornerRadius: 10))
            // Zone de toucher de 44 points, sans grossir la pastille.
            .padding(.vertical, 4)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityHint(grade.name)
    }

    /// Une note simulée se distingue des vraies.
    private var background: Color {
        grade.isReal ? Color(.tertiarySystemFill) : Color.orange.opacity(0.25)
    }
}
