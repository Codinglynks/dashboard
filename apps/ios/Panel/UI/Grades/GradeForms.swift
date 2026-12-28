import SwiftUI

private let maxTests = 20

private func decimal(_ text: String) -> Double? { Double(text.replacing(",", with: ".")) }

/// Nombre à virgule, sur une ligne de formulaire.
private struct DecimalField: View {
    let label: String
    @Binding var text: String
    var suffix: String?

    var body: some View {
        LabeledContent(label) {
            HStack(spacing: 2) {
                TextField(label, text: $text)
                    .keyboardType(.decimalPad)
                    .multilineTextAlignment(.trailing)
                    .monospacedDigit()
                    .foregroundStyle(.primary)
                    .onChange(of: text) { old, new in
                        if !isAccepted(new) { text = old }
                    }
                if let suffix { Text(suffix) }
            }
        }
    }

    private func isAccepted(_ text: String) -> Bool {
        text.count <= 6 && text.allSatisfy { $0.isNumber || $0 == "," || $0 == "." }
    }
}

// MARK: - Simulation

/// Note ajoutée pour voir son effet sur les moyennes ; elle reste sur la page des notes.
struct SimulationSheet: View {
    @Environment(\.dismiss) private var dismiss
    @State private var valueText = "10"
    @State private var scaleText = "20"
    @State private var coefText = "1"
    let period: String
    let subject: Subject
    let onAdd: (SimulatedGrade) -> Void

    /// Nil tant que la saisie est incomplète ou impossible.
    private var grade: SimulatedGrade? {
        guard let value = decimal(valueText), let scale = decimal(scaleText), let coef = decimal(coefText),
              (1...1000).contains(scale), value <= scale, (0.1...100).contains(coef)
        else { return nil }
        return SimulatedGrade(
            id: UUID().uuidString, period: period, subject: subject.key, name: "Note simulée",
            value: value, scale: scale, coef: coef
        )
    }

    var body: some View {
        SheetPage("Simuler une note", subtitle: subjectTitle(subject.name)) {
            Form {
                Section {
                    DecimalField(label: "Note", text: $valueText)
                    DecimalField(label: "Sur", text: $scaleText)
                    DecimalField(label: "Coefficient", text: $coefText)
                } footer: {
                    Text("Cette note disparaîtra en quittant la page.")
                }
                Section { SubmitButton("Ajouter", action: add).disabled(grade == nil) }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func add() {
        guard let grade else { return }
        onAdd(grade)
        dismiss()
    }
}

// MARK: - Objectif

private func inTests(_ tests: Int) -> String { tests == 1 ? "en un seul contrôle" : "en \(tests) contrôles" }

/// Objectif sous les notes d'une matière.
func goalLabel(_ goal: GradeGoal, _ plan: GoalPlan) -> String {
    let target = fmtGrade(goal.target)
    switch plan.result {
    case .needed(let value):
        let coef = goal.coef == 1 ? "" : " (coef. \(fmtGrade(goal.coef)))"
        let tests = plan.tests > 1 ? " sur \(plan.tests) contrôles" : ""
        return "Objectif \(target) : \(fmtGrade(value))\(coef) minimum\(tests)"
    case .reached: return "Objectif \(target) atteint"
    case .impossible: return "Objectif \(target) : impossible \(inTests(plan.tests))"
    case .unknown: return "Objectif \(target)"
    }
}

private func resultText(_ plan: GoalPlan, _ average: Double?) -> String? {
    switch plan.result {
    case .needed(let value):
        let when = plan.tests == 1 ? "au prochain contrôle" : "aux \(plan.tests) prochains contrôles"
        return "Note à obtenir \(when) : \(fmtGrade(value))/20 minimum"
    case .reached:
        return "Objectif atteint : votre moyenne est de \(average.map { fmtGrade($0) } ?? "")/20"
    case .impossible:
        return "Impossible à atteindre \(inTests(plan.tests)), même avec 20/20"
    case .unknown:
        return nil
    }
}

struct GoalSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.user) private var user
    @State private var action = FormAction()
    @State private var targetText: String
    @State private var coefText: String
    /// Nil : Panel choisit le nombre de contrôles.
    @State private var tests: Int?
    let subject: Subject
    let current: GradeGoal?
    let onSave: (_ target: Double, _ coef: Double, _ tests: Int?) async throws -> Void
    let onDelete: () async throws -> Void

    init(
        subject: Subject, current: GradeGoal?,
        onSave: @escaping (_ target: Double, _ coef: Double, _ tests: Int?) async throws -> Void,
        onDelete: @escaping () async throws -> Void
    ) {
        self.subject = subject
        self.current = current
        self.onSave = onSave
        self.onDelete = onDelete
        _targetText = State(initialValue: fmtGrade(current?.target ?? suggestedTarget(subject.average)))
        _coefText = State(initialValue: fmtGrade(current?.coef ?? 1))
        _tests = State(initialValue: current?.tests)
    }

    private var target: Double? { decimal(targetText).flatMap { (0.1...20).contains($0) ? $0 : nil } }
    private var coef: Double? { decimal(coefText).flatMap { (0.1...100).contains($0) ? $0 : nil } }

    private var plan: GoalPlan? {
        guard let target, let coef else { return nil }
        return planGoal(subject.grades, target: target, coef: coef, tests: tests, maxGrade: user.goalMaxGrade)
    }

    private var subtitle: String {
        let average = subject.average.map { " (moyenne : \(fmtGrade($0)))" } ?? ""
        return subjectTitle(subject.name) + average
    }

    var body: some View {
        let plan = self.plan
        SheetPage(current == nil ? "Fixer un objectif" : "Modifier l’objectif", subtitle: subtitle) {
            Form {
                Section {
                    DecimalField(label: "Objectif", text: $targetText, suffix: "/20")
                    DecimalField(label: "Coefficient par contrôle", text: $coefText)
                }
                testsSection(tests ?? plan?.tests ?? 1)
                if let plan, let text = resultText(plan, subject.average) {
                    Section { Notice(text, tone: plan.result == .impossible ? .error : .info, icon: "flag.fill") }
                }
                Section {
                    FormError(action.error)
                    SubmitButton("Valider", isBusy: action.isBusy, action: save).disabled(plan == nil)
                }
                if current != nil {
                    Section {
                        Button("Supprimer l’objectif", systemImage: "trash", role: .destructive, action: delete)
                            .disabled(action.isBusy)
                    }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func testsSection(_ shown: Int) -> some View {
        Section {
            Toggle(
                "Choisir le nombre de contrôles",
                isOn: Binding { tests != nil } set: { isOn in withAnimation { tests = isOn ? shown : nil } }
            )
            if tests != nil {
                NumberStepper(label: "Contrôles", value: Binding { shown } set: { tests = $0 }, range: 1...maxTests)
            }
        } footer: {
            if tests == nil {
                Text(verbatim: "Panel répartit l’objectif sur \(shown) contrôle\(shown > 1 ? "s" : "").")
            }
        }
    }

    private func save() {
        guard let target, let coef else { return }
        let tests = self.tests
        action.run {
            try await onSave(target, coef, tests)
            dismiss()
        }
    }

    private func delete() {
        action.run {
            try await onDelete()
            dismiss()
        }
    }
}
