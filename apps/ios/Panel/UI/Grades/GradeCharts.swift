import Charts
import SwiftUI

/// Page « Graphiques » : évolution, matières, points forts et badges.
struct GradeCharts: View {
    let book: GradeBook
    let period: Period

    /// Matières notées, de celle qui dépasse le plus la classe à celle qui en est le plus loin.
    private var rated: [Subject] {
        let subjects = period.subjects.filter { !$0.isCategory && $0.average != nil }
        return subjects.sorted { gap($0) > gap($1) }
    }

    private func gap(_ subject: Subject) -> Double {
        (subject.average ?? 0) - (subject.classAverage ?? period.classGeneralAverage ?? 0)
    }

    var body: some View {
        AverageHistoryChart(period.history)
        SubjectAveragesChart(period)
        strengths
        Section("Badges") {
            ForEach(Badge.allCases, id: \.self) { BadgeRow(badge: $0, count: book.badges[$0] ?? 0) }
        }
    }

    @ViewBuilder private var strengths: some View {
        let subjects = rated
        if !subjects.isEmpty {
            Section("Vos points forts") {
                ForEach(Array(subjects.prefix(3))) { StrengthRow(subject: $0) }
            }
            Section {
                ForEach(Array(subjects.suffix(3).reversed())) { StrengthRow(subject: $0) }
            } header: {
                Text("Vos points faibles")
            } footer: {
                Text("Calculés selon la différence entre votre moyenne et celle de la classe.")
            }
        }
    }
}

/// Écart à la moyenne de la classe, comme les points forts et faibles d'Ecole Directe Plus.
private struct StrengthRow: View {
    let subject: Subject

    private var gap: String? {
        guard let average = subject.average, let classAverage = subject.classAverage else { return nil }
        let gap = average - classAverage
        return "\(gap >= 0 ? "+" : "−")\(fmtGrade(abs(gap))) par rapport à la classe"
    }

    var body: some View {
        HStack(spacing: 12) {
            RowText(subjectTitle(subject.name), text: gap)
            Text(fmtAverage(subject.average)).font(.headline).monospacedDigit()
        }
        .accessibilityElement(children: .combine)
    }
}

/* « Vous » porte la couleur d'accent ; la classe, simple repère, reste neutre. */

private struct ChartLegend: View {
    var body: some View {
        HStack(spacing: 16) {
            item(.accentColor, "Vous")
            item(.secondary, "Classe")
        }
        .font(.footnote)
        .foregroundStyle(.secondary)
        .accessibilityHidden(true)
    }

    private func item(_ color: Color, _ label: String) -> some View {
        HStack(spacing: 6) {
            Circle().fill(color).frame(width: 10, height: 10)
            Text(label)
        }
    }
}

// MARK: - Moyenne générale

private struct AveragePoint: Identifiable {
    let id: Int
    let day: Day
    let average: Double
    let classAverage: Double?

    var date: Date { pickerDate(day) }
}

/// Évolution de la moyenne générale. Un doigt posé sur la courbe donne les valeurs du jour.
private struct AverageHistoryChart: View {
    @ScaledMetric private var height: CGFloat = 220
    @State private var picked: Date?
    private let points: [AveragePoint]

    init(_ history: [HistoryPoint]) {
        points = history.enumerated().compactMap { index, point -> AveragePoint? in
            guard let day = point.date, let average = point.average else { return nil }
            return AveragePoint(id: index, day: day, average: average, classAverage: point.classAverage)
        }
    }

    private var shown: AveragePoint? {
        guard let picked else { return points.last }
        return points.min { abs($0.date.timeIntervalSince(picked)) < abs($1.date.timeIntervalSince(picked)) }
    }

    private var range: ClosedRange<Double> {
        let values = points.map(\.average) + points.compactMap(\.classAverage)
        let top = (values.max() ?? 20).rounded(.up)
        let bottom = (values.min() ?? 0).rounded(.down)
        return max(0, bottom - 1)...max(top, min(20, top + 1))
    }

    var body: some View {
        if points.count > 1, let first = points.first, let last = points.last {
            Section("Moyenne générale") {
                VStack(alignment: .leading, spacing: 12) {
                    ChartLegend()
                    if let shown { Text(summary(shown)).font(.subheadline).monospacedDigit() }
                    chart
                        .frame(height: height)
                        .accessibilityElement(children: .contain)
                        .accessibilityLabel(label(first, last))
                }
                .padding(.vertical, 8)
            }
        }
    }

    private func label(_ first: AveragePoint, _ last: AveragePoint) -> String {
        "Moyenne générale, de \(fmtGrade(first.average)) à \(fmtGrade(last.average))"
    }

    private func summary(_ point: AveragePoint) -> String {
        let group = point.classAverage.map { " (classe : \(fmtGrade($0)))" } ?? ""
        return "\(fmtDate(point.day)) : \(fmtGrade(point.average))\(group)"
    }

    private var chart: some View {
        Chart {
            classCurve
            ownCurve
            selection
        }
        .chartYScale(domain: range)
        .chartXAxis {
            AxisMarks(values: .automatic(desiredCount: 4)) { _ in
                AxisGridLine()
                AxisValueLabel(format: .dateTime.day().month(.abbreviated).locale(french))
            }
        }
        .chartXSelection(value: $picked)
    }

    @ChartContentBuilder private var classCurve: some ChartContent {
        ForEach(points) { point in
            if let average = point.classAverage {
                LineMark(
                    x: .value("Date", point.date), y: .value("Moyenne", average), series: .value("Courbe", "Classe")
                )
                .foregroundStyle(Color.secondary)
                .lineStyle(StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round, dash: [2, 5]))
                .accessibilityLabel(fmtDate(point.day))
                .accessibilityValue("Classe : \(fmtGrade(average))")
            }
        }
    }

    @ChartContentBuilder private var ownCurve: some ChartContent {
        ForEach(points) { point in
            LineMark(
                x: .value("Date", point.date), y: .value("Moyenne", point.average), series: .value("Courbe", "Vous")
            )
            .foregroundStyle(Color.accentColor)
            .lineStyle(StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
            .accessibilityLabel(fmtDate(point.day))
            .accessibilityValue("Vous : \(fmtGrade(point.average))")
        }
    }

    @ChartContentBuilder private var selection: some ChartContent {
        if let shown {
            if picked != nil {
                RuleMark(x: .value("Date", shown.date))
                    .foregroundStyle(Color.secondary.opacity(0.4))
                    .accessibilityHidden(true)
            }
            if let average = shown.classAverage {
                PointMark(x: .value("Date", shown.date), y: .value("Moyenne", average))
                    .foregroundStyle(Color.secondary)
                    .accessibilityHidden(true)
            }
            PointMark(x: .value("Date", shown.date), y: .value("Moyenne", shown.average))
                .foregroundStyle(Color.accentColor)
                .symbolSize(90)
                .accessibilityHidden(true)
        }
    }
}

// MARK: - Moyennes par matière

/// Votre barre, et un repère pour la moyenne de la classe.
private struct SubjectAveragesChart: View {
    private let subjects: [Subject]

    init(_ period: Period) {
        subjects = period.subjects.filter { !$0.isCategory && $0.average != nil }
    }

    var body: some View {
        if !subjects.isEmpty {
            Section("Moyennes par matière") {
                ChartLegend()
                ForEach(subjects) { SubjectBar(subject: $0, average: $0.average ?? 0) }
            }
        }
    }
}

private struct SubjectBar: View {
    let subject: Subject
    let average: Double

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(subjectTitle(subject.name)).lineLimit(2).frame(maxWidth: .infinity, alignment: .leading)
                if let classAverage = subject.classAverage {
                    Text("classe \(fmtGrade(classAverage))").font(.footnote).foregroundStyle(.secondary)
                }
                Text(fmtGrade(average)).font(.headline)
            }
            .monospacedDigit()
            bar.accessibilityHidden(true)
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .combine)
    }

    private var bar: some View {
        Chart {
            BarMark(x: .value("Vous", average), y: .value("Matière", subject.key))
                .foregroundStyle(Color.accentColor)
                .cornerRadius(4)
            if let classAverage = subject.classAverage {
                RuleMark(x: .value("Classe", classAverage))
                    .foregroundStyle(Color.primary)
                    .lineStyle(StrokeStyle(lineWidth: 2))
            }
        }
        .chartXScale(domain: 0...max(20, average))
        .chartXAxis(.hidden)
        .chartYAxis(.hidden)
        .chartPlotStyle { $0.background(Color(.tertiarySystemFill), in: .rect(cornerRadius: 4)) }
        .frame(height: 12)
    }
}
