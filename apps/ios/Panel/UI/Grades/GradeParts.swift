import SwiftUI

/// Moyennes calculées avec les matières retirées sur cet appareil et les notes simulées.
@MainActor
func currentGradeBook(
    _ loaded: LoadedGrades, _ preferences: Preferences, simulated: [SimulatedGrade] = []
) -> GradeBook {
    gradeBook(loaded.raw, excluded: preferences.excludedSubjects, simulated: simulated)
}

/// Note et son barème, ou la note ramenée sur 20 si l'utilisateur préfère.
struct GradeText: View {
    @Environment(AppContainer.self) private var container
    let grade: Grade
    /// Police du barème, quand la note est écrite en grand.
    var scaleFont: Font?

    init(_ grade: Grade, scaleFont: Font? = nil) {
        self.grade = grade
        self.scaleFont = scaleFont
    }

    var body: some View {
        text.monospacedDigit().lineLimit(1)
    }

    private var text: Text {
        guard let value = grade.value else { return Text(verbatim: grade.label) }
        let isUniform = container.preferences.uniformScale && grade.scale != 20
        let mark = Text(verbatim: isUniform ? fmtGrade(value * 20 / grade.scale) : grade.label)
        var scale: Text = Text(verbatim: "/\(fmtGrade(isUniform ? 20 : grade.scale))").foregroundStyle(.secondary)
        if let scaleFont { scale = scale.font(scaleFont) }
        return Text("\(mark)\(scale)")
    }
}

/// Dernière note reçue, sur la page d'accueil.
struct GradeCard: View {
    @ScaledMetric(relativeTo: .body) private var width: CGFloat = 168
    let grade: Grade

    init(_ grade: Grade) {
        self.grade = grade
    }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 20)
        VStack(alignment: .leading, spacing: 4) {
            GradeText(grade, scaleFont: .headline).font(.title.bold())
            Text(subjectTitle(grade.subjectName)).font(.subheadline.weight(.semibold)).lineLimit(1)
            Text(grade.name).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
            if let date = grade.date {
                Text(fmtDayShort(date)).font(.caption).foregroundStyle(.secondary)
            }
        }
        .padding(16)
        .frame(width: width, alignment: .leading)
        .background(subjectColor(grade.subjectName).opacity(0.18), in: shape)
        .background(Color(.secondarySystemGroupedBackground), in: shape)
        .contentShape(shape)
        .accessibilityElement(children: .combine)
    }
}

/// Note dans une liste, avec sa matière.
struct GradeRow: View {
    let grade: Grade

    private var details: String {
        [grade.name, grade.date.map { fmtDayShort($0) }].compactMap(\.self).joined(separator: " • ")
    }

    var body: some View {
        HStack(spacing: 12) {
            Circle().fill(subjectColor(grade.subjectName)).frame(width: 10, height: 10).accessibilityHidden(true)
            RowText(subjectTitle(grade.subjectName), text: details)
            GradeText(grade).font(.headline)
        }
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
    }
}

extension Badge {
    var icon: String {
        switch self {
        case .star: "star.fill"
        case .bestStudent: "trophy.fill"
        case .greatStudent: "hand.thumbsup.fill"
        case .stonks: "chart.line.uptrend.xyaxis"
        case .keepOnFire: "flame.fill"
        case .meh: "equal"
        }
    }

    var color: Color {
        switch self {
        case .star: .orange
        case .bestStudent: .purple
        case .greatStudent: .blue
        case .stonks: .green
        case .keepOnFire: .red
        case .meh: .gray
        }
    }
}

struct BadgeRow: View {
    let badge: Badge
    /// Nombre de fois où il a été obtenu.
    var count: Int?

    var body: some View {
        HStack(spacing: 12) {
            IconBadge(badge.icon, color: badge.color)
            RowText(badge.label, text: badge.description)
            if let count { Text("\(count)").font(.headline).monospacedDigit() }
        }
        .accessibilityElement(children: .combine)
    }
}
