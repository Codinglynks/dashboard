import SwiftUI

// MARK: - Affichage

struct ThemePicker: View {
    @Environment(AppContainer.self) private var container

    init() {}

    var body: some View {
        Picker("Thème", selection: Bindable(container.preferences).theme) {
            ForEach(ThemeMode.allCases, id: \.self) { Text($0.label).tag($0) }
        }
    }
}

struct DisplaySettings: View {
    var body: some View {
        Form {
            Section {
                ThemePicker()
            } footer: {
                Text(
                    """
                    La taille du texte, le contraste et les animations suivent les réglages de l’appareil. Ce choix \
                    est propre à cet appareil.
                    """
                )
            }
        }
    }
}

// MARK: - Général

private struct HomePage: Identifiable {
    let id: String
    let label: String

    static let all = [
        HomePage(id: "dashboard", label: "Tableau de bord"),
        HomePage(id: "homeworks", label: "Cahier de texte"),
        HomePage(id: "agenda", label: "Agenda"),
        HomePage(id: "grades", label: "Notes"),
        HomePage(id: "messaging", label: "Messagerie"),
        HomePage(id: "gmail", label: "Gmail"),
    ]

    /// Notes et Messagerie demandent une école, Gmail demande Google.
    func isAvailable(_ linked: Integrations) -> Bool {
        switch id {
        case "grades", "messaging": linked.school.linked
        case "gmail": linked.google.hasGmail
        default: true
        }
    }
}

struct HomePagePicker: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    @Environment(\.linked) private var linked
    @Environment(\.user) private var user
    /// Page choisie, le temps que Panel l'enregistre.
    @State private var choice: String?

    init() {}

    var body: some View {
        let pages = HomePage.all.filter { $0.isAvailable(linked) }
        let current = choice ?? user.homePage
        let shown = pages.contains { $0.id == current } ? current : "dashboard"
        Picker("Page d’accueil", selection: Binding { shown } set: { save($0) }) {
            ForEach(pages) { Text($0.label).tag($0.id) }
        }
    }

    private func save(_ page: String) {
        choice = page
        notifier.run {
            defer { choice = nil }
            try await container.api.patch("/api/account/preferences", ["homePage": .string(page)])
            container.session.updateUser { $0.homePage = page }
        }
    }
}

struct GeneralSettings: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    @Environment(\.user) private var user
    /// Limite en cours de réglage ; nil : celle du compte.
    @State private var goal: Int?

    private var savedGoal: Int { Int(user.goalMaxGrade) }

    var body: some View {
        Form {
            Section { HomePagePicker() }
            Section {
                Toggle(isOn: Bindable(container.preferences).uniformScale) {
                    SettingLabel(
                        "Tous les barèmes sur 20", text: "Une note sur 10 s’affiche ramenée à 20.", icon: "percent",
                        color: .purple
                    )
                }
                NumberStepper(
                    label: "Répartir un objectif au-dessus de", value: Binding { goal ?? savedGoal } set: { goal = $0 },
                    range: 1...20
                )
            } header: {
                Text("Notes")
            } footer: {
                Text(
                    """
                    Note sur 20. Si l’objectif est aussi haut, il est réparti sur plusieurs contrôles seulement quand \
                    un seul ne suffit pas.
                    """
                )
            }
            Section("Présentation") {
                Button(action: restart) {
                    SettingLabel(
                        "Revoir la présentation de Panel",
                        text: "Bienvenue, connexions et préférences, depuis le début.",
                        icon: "sparkles", color: .pink
                    )
                }
                .foregroundStyle(.primary)
            }
        }
        // Plusieurs touchers de suite : seule la dernière valeur est enregistrée.
        .task(id: goal) {
            guard goal != nil else { return }
            try? await Task.sleep(for: .milliseconds(600))
            if !Task.isCancelled { saveGoal() }
        }
        .onDisappear(perform: saveGoal)
    }

    private func saveGoal() {
        guard let goal, goal != savedGoal else { return }
        notifier.run {
            try await container.api.patch("/api/account/preferences", ["goalMaxGrade": .int(goal)])
            container.session.updateUser { $0.goalMaxGrade = Double(goal) }
        }
    }

    private func restart() {
        notifier.run { try await container.sendOnboarding(.restart) }
    }
}

// MARK: - À propos

struct AboutSettings: View {
    private static let repository = URL(string: "https://github.com/Magic-Fish-Labs/Ecole-Directe-Plus")!

    var body: some View {
        Form {
            Section {
                SettingLabel("Panel pour iOS", text: "Version \(appVersion)", icon: "square.text.square.fill")
                Text(
                    """
                    Panel regroupe vos tâches, votre agenda Google, vos mails et vos données École Directe. Service \
                    non affilié à Aplim (éditeur d’École Directe).
                    """
                )
            }
            Section("Licences") {
                DisclosureGroup {
                    Text(ecoleDirectePlusLicence).font(.footnote).foregroundStyle(.secondary).textSelection(.enabled)
                    Link(destination: Self.repository) { ExternalRow { Text("Voir le dépôt") } }
                } label: {
                    SettingLabel(
                        "Ecole Directe Plus", text: "Calcul des moyennes. Licence MIT, Copyright (c) 2024 Magic-Fish",
                        icon: "function", color: .teal
                    )
                }
            }
        }
    }
}

private let ecoleDirectePlusLicence = """
MIT License

Copyright (c) 2024 Magic-Fish

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated \
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the \
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit \
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the \
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE \
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR \
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR \
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
"""
