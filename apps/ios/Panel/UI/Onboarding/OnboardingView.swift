import SwiftUI

/// Assistant de première connexion, plein écran. Chaque étape peut être passée.
struct OnboardingView: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    @Environment(\.linked) private var linked
    @Environment(\.user) private var user
    @State private var school = SchoolSignIn(.link)

    private var visible: [OnboardingStep] { visibleSteps(linked) }
    private var step: OnboardingStep { resolveStep(user.onboarding.step, visible) }
    private var previous: OnboardingStep? { previousStep(visible, step) }
    private var next: OnboardingStep? { nextStep(visible, step) }

    private var progress: Double {
        Double((visible.firstIndex(of: step) ?? 0) + 1) / Double(max(1, visible.count))
    }

    /// Une connexion pas encore faite se passe ; tout le reste se continue.
    private var isSkippable: Bool {
        (step == .school || step == .google) && stepStatus(step, user.onboarding, linked, visible: visible) != .done
    }

    var body: some View {
        NavigationStack {
            Form {
                Section { StepTitle(step: step, title: title) }.listRowBackground(Color.clear)
                content
            }
            .id(step)
            .scrollDismissesKeyboard(.interactively)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
            .background(Color(.systemGroupedBackground))
            .safeAreaBar(edge: .bottom) {
                SubmitButton(buttonTitle, action: advance)
                    .frame(maxWidth: 480)
                    .padding(.horizontal, 24)
                    .padding(.bottom, 12)
            }
            .toolbar { toolbar }
            .navigationBarTitleDisplayMode(.inline)
        }
        .animation(.default, value: step)
        .schoolSteps(school)
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) {
            if let previous { Button("Précédent") { send(.goTo(previous)) } } else { LogoutButton() }
        }
        ToolbarItem(placement: .principal) {
            ProgressView(value: progress).frame(width: 96).accessibilityLabel("Avancement")
        }
        if next != nil {
            ToolbarItem(placement: .topBarTrailing) { Button("Quitter") { send(.dismiss) } }
        }
    }

    @ViewBuilder private var content: some View {
        switch step {
        case .welcome: WelcomeStep()
        case .school: SchoolStep(signIn: school)
        case .google: GoogleStep()
        case .preferences: PreferencesStep()
        case .tour: TourStep()
        case .done: DoneStep(visible: visible)
        }
    }

    private var title: String {
        switch step {
        case .welcome: "Bienvenue"
        case .school: schoolTitle(linked)
        case .google: "Google"
        case .preferences: "Préférences"
        case .tour: "En un coup d’œil"
        case .done: "Terminé"
        }
    }

    private var buttonTitle: String {
        if next == nil { return "Terminer" }
        if previous == nil { return "Commencer" }
        return isSkippable ? "Passer" : "Suivant"
    }

    private func advance() {
        guard let next else { return send(.complete) }
        send(isSkippable ? .skip(from: step, to: next) : .advance(from: step, to: next))
    }

    private func send(_ action: OnboardingAction) {
        notifier.run { try await container.sendOnboarding(action) }
    }
}

private func schoolTitle(_ linked: Integrations) -> String {
    let hasEcoleDirecte = linked.config.edServerEnabled || linked.ecoleDirecte.linked
    let hasPronote = linked.config.pronoteEnabled || linked.pronote.linked
    if hasEcoleDirecte, hasPronote { return "École Directe ou Pronote" }
    return hasPronote ? "Pronote" : "École Directe"
}

private struct StepTitle: View {
    let step: OnboardingStep
    let title: String

    var body: some View {
        VStack(spacing: 12) {
            if step == .welcome { PanelLogo() }
            Text(title).font(.largeTitle.bold()).multilineTextAlignment(.center).accessibilityAddTraits(.isHeader)
        }
        .frame(maxWidth: .infinity)
    }
}

/// Point d'une présentation : icône, titre et explication.
private struct PointRow: View {
    let icon: String
    let color: Color
    let title: String
    let text: String

    var body: some View {
        HStack(spacing: 16) {
            Image(systemName: icon).font(.title2).foregroundStyle(color).frame(minWidth: 36).accessibilityHidden(true)
            RowText(title, text: text, textLines: 6)
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Étapes

private struct WelcomeStep: View {
    @Environment(\.linked) private var linked
    @Environment(\.user) private var user

    var body: some View {
        Section {
            Text(
                "Bonjour \(user.displayName). Panel réunit en un seul endroit votre travail à faire et votre emploi du temps."
            )
        }
        Section {
            PointRow(
                icon: "book.fill", color: .orange, title: "Votre cahier de textes",
                text: """
                Les devoirs d’École Directe\(linked.config.pronoteEnabled ? " ou de Pronote" : "") et vos tâches, côte à côte.
                """
            )
            PointRow(
                icon: "calendar", color: .red, title: "Votre agenda", text: "Vos tâches placées dans vos créneaux libres."
            )
            PointRow(icon: "envelope.fill", color: .blue, title: "Vos mails", text: "Un mail devient une tâche en un geste.")
        } footer: {
            VStack(alignment: .leading, spacing: 8) {
                Text("Chaque étape peut être passée, et la présentation se relance depuis les Paramètres.")
                PrivacyText(before: "Ce que Panel fait de vos données est expliqué dans la ", after: ".")
            }
        }
    }
}

private struct SchoolStep: View {
    @Environment(\.linked) private var linked
    let signIn: SchoolSignIn
    @State private var chosen = School.ecoleDirecte

    private var hasEcoleDirecte: Bool { linked.config.edServerEnabled }
    private var hasPronote: Bool { linked.config.pronoteEnabled }

    private var school: School {
        if !hasEcoleDirecte { return .pronote }
        return hasPronote ? chosen : .ecoleDirecte
    }

    private var linkedSchool: String? {
        let schools = [(School.ecoleDirecte, linked.ecoleDirecte), (.pronote, linked.pronote)]
        guard let (school, status) = schools.first(where: { $0.1.linked && !$0.1.needsReauth }) else { return nil }
        return "\(school.label) est déjà rattaché\(status.displayName.map { " (\($0))" } ?? ""). Rien à faire ici."
    }

    var body: some View {
        if let linkedSchool {
            Section { Notice(linkedSchool, tone: .info, icon: "checkmark.circle.fill") }
        } else if !hasEcoleDirecte, !hasPronote {
            Section {
                Notice(
                    """
                    Le rattachement d’École Directe n’est pas disponible sur cette instance. Le reste de Panel fonctionne \
                    normalement.
                    """,
                    tone: .info
                )
            }
        } else {
            form
        }
    }

    @ViewBuilder private var form: some View {
        Section {
            Text("Rattachez votre compte pour retrouver vos devoirs, vos notes et vos messages dans Panel.")
            if hasEcoleDirecte, hasPronote {
                Picker("École", selection: $chosen) {
                    Text(School.ecoleDirecte.label).tag(School.ecoleDirecte)
                    Text(School.pronote.label).tag(School.pronote)
                }
                .pickerStyle(.segmented)
            }
            if school == .ecoleDirecte, linked.ecoleDirecte.linked {
                Notice("La connexion à École Directe a expiré : reconnectez-vous.")
            }
            if school == .pronote, linked.pronote.linked {
                Notice("La session Pronote a expiré : reconnectez-vous.")
            }
        }
        if school == .ecoleDirecte { SchoolFields(signIn) } else { PronoteFields(known: linked.pronote) }
    }
}

private struct GoogleStep: View {
    @Environment(\.linked) private var linked

    var body: some View {
        Section {
            if linked.google.gmailEnabled {
                Text("Connectez Google pour planifier vos tâches dans vos créneaux libres et transformer un mail en tâche.")
            } else {
                Text("Connectez Google pour planifier vos tâches dans vos créneaux libres.")
            }
        }
        GoogleFeatureRows(features: [.calendar, .gmail])
    }
}

private struct PreferencesStep: View {
    var body: some View {
        Section { ThemePicker() }
        Section {
            HomePagePicker()
        } footer: {
            Text("Le thème est propre à cet appareil. Tout se change plus tard dans les Paramètres.")
        }
    }
}

private struct TourStep: View {
    var body: some View {
        Section {
            PointRow(
                icon: "plus.circle.fill", color: .blue, title: "Ajoutez une tâche",
                text: "Le bouton + de l’accueil et du cahier de texte."
            )
            PointRow(
                icon: "checkmark.circle.fill", color: .green, title: "Cochez ce qui est fait",
                text: "Devoirs et tâches se cochent de la même façon, même hors ligne."
            )
            PointRow(
                icon: "calendar.badge.clock", color: .red, title: "Planifiez",
                text: "Ouvrez une tâche ou un contrôle : Panel propose des créneaux libres."
            )
            PointRow(
                icon: "chart.line.uptrend.xyaxis", color: .purple, title: "Simulez une note",
                text: "Dans Notes, ajoutez une note fictive et voyez votre moyenne changer."
            )
        }
    }
}

private struct DoneStep: View {
    private struct Line: Identifiable {
        let name: String
        let icon: String
        let color: Color
        let isConnected: Bool
        var id: String { name }
    }

    @Environment(\.linked) private var linked
    let visible: [OnboardingStep]

    private var lines: [Line] {
        var lines: [Line] = []
        if visible.contains(.school) {
            let isLinked = linked.ecoleDirecte.linked || linked.pronote.linked
            var name = schoolTitle(linked)
            if linked.pronote.linked { name = School.pronote.label }
            if linked.ecoleDirecte.linked { name = School.ecoleDirecte.label }
            lines.append(Line(name: name, icon: "graduationcap.fill", color: .blue, isConnected: isLinked))
        }
        if visible.contains(.google) {
            let features = linked.google.features
            lines.append(Line(name: "Google Agenda", icon: "calendar", color: .red, isConnected: features.calendar))
            if linked.google.gmailEnabled {
                lines.append(Line(name: "Gmail", icon: "envelope.fill", color: .blue, isConnected: features.gmail))
            }
        }
        return lines
    }

    var body: some View {
        Section {
            Text("Tout est prêt. Voici où en sont vos connexions :")
        }
        Section {
            ForEach(lines) { line in
                HStack(spacing: 12) {
                    IconBadge(line.icon, color: line.color)
                    LabeledContent(line.name, value: line.isConnected ? "Connecté" : "Non connecté")
                }
            }
        } footer: {
            Text("Les connexions se terminent quand vous voulez dans Plus › Paramètres › Connexions.")
        }
    }
}
