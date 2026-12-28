import SwiftUI

/// Alertes de Panel ; le nom de chaque cas est celui de l'API.
private enum PushKind: String, CaseIterable, Identifiable {
    case grades, homework, mails, reminder

    var id: String { rawValue }

    var label: String {
        switch self {
        case .grades: "Nouvelles notes"
        case .homework: "Nouveaux devoirs"
        case .mails: "Nouveaux mails"
        case .reminder: "Rappel du soir"
        }
    }

    var help: String {
        switch self {
        case .grades:
            "Matière et intitulé sont affichés, jamais la note."
        case .homework:
            "Devoirs et contrôles ajoutés au cahier de textes, avec la matière et l’échéance."
        case .mails:
            "Mails non lus de la boîte de réception Gmail, sans les promotions, les réseaux sociaux et les forums."
        case .reminder:
            """
            Contrôles, devoirs et tâches à faire pour le lendemain. Envoyé à partir de 18 h, seulement s’il y a \
            quelque chose à rappeler.
            """
        }
    }

    var icon: String {
        switch self {
        case .grades: "chart.bar.fill"
        case .homework: "book.fill"
        case .mails: "envelope.fill"
        case .reminder: "clock.fill"
        }
    }

    var color: Color {
        switch self {
        case .grades: .blue
        case .homework: .orange
        case .mails: .red
        case .reminder: .indigo
        }
    }

    func isOn(_ settings: PushSettings) -> Bool {
        switch self {
        case .grades: settings.grades
        case .homework: settings.homework
        case .mails: settings.mails
        case .reminder: settings.reminder
        }
    }

    func isAvailable(_ linked: Integrations) -> Bool {
        switch self {
        case .grades, .homework: linked.ecoleDirecte.linked
        case .mails: linked.google.features.gmail
        case .reminder: true
        }
    }
}

struct NotificationsSettings: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    @Environment(\.linked) private var linked
    @Environment(\.scenePhase) private var phase
    @State private var loader = Loader<PushStatus>()
    /// Alertes touchées, le temps que Panel les enregistre.
    @State private var changes: [PushKind: Bool] = [:]

    var body: some View {
        Form {
            DeviceAlerts()
            Section {
                LoaderContent(loader) { status in alerts(container.push.status ?? status) }
            } header: {
                Text("Alertes")
            } footer: {
                Text(
                    """
                    Ces choix valent pour tous vos appareils. Les alertes peuvent arriver avec un peu de retard : \
                    Panel vérifie vos comptes à intervalles réguliers.
                    """
                )
            }
            Section {
                Button("Envoyer une notification d’essai", systemImage: "bell", action: sendTest)
            }
        }
        .loads(loader) {
            try await container.push.refresh()
            return container.push.status ?? PushStatus()
        }
        // Retour des réglages d'iOS : l'autorisation a pu changer.
        .onChange(of: phase) { _, phase in
            if phase == .active { Task { await loader.reload() } }
        }
    }

    private func alerts(_ status: PushStatus) -> some View {
        ForEach(PushKind.allCases.filter { $0.isAvailable(linked) }) { kind in
            Toggle(
                isOn: Binding { changes[kind] ?? kind.isOn(status.settings) } set: { change(kind, $0) }
            ) {
                SettingLabel(kind.label, text: kind.help, icon: kind.icon, color: kind.color)
            }
        }
    }

    private func change(_ kind: PushKind, _ isOn: Bool) {
        changes[kind] = isOn
        notifier.run {
            defer { changes[kind] = nil }
            try await container.push.update(kind.rawValue, isOn)
        }
    }

    private func sendTest() {
        notifier.run {
            try await container.push.test()
            notifier.show("Notification envoyée.", icon: "bell.fill")
        }
    }
}

/// Abonnement de cet appareil ; iOS demande son autorisation au moment de l'activer.
private struct DeviceAlerts: View {
    @Environment(AppContainer.self) private var container
    @Environment(\.user) private var user
    @State private var action = FormAction()
    /// État demandé, le temps que l'abonnement change.
    @State private var target: Bool?

    private var push: PushDevice { container.push }
    private var isBlocked: Bool { push.permission == .denied }

    private var isLocked: Bool {
        if action.isBusy { return true }
        guard let status = push.status else { return true }
        return !push.isEnabled && (isBlocked || !status.apns)
    }

    var body: some View {
        Section {
            Toggle(isOn: Binding { target ?? push.isEnabled } set: { change($0) }) {
                SettingLabel("Activer les notifications sur cet appareil", icon: "bell.badge.fill", color: .red)
            }
            .disabled(isLocked)
            FormError(action.error)
            if push.status?.apns == false {
                Notice("Les notifications ne sont pas disponibles sur cette instance de Panel.", tone: .info)
            } else if isBlocked {
                Notice("Les notifications de Panel sont bloquées par iOS.", action: "Réglages", onAction: openSettings)
            }
        }
    }

    private func change(_ isOn: Bool) {
        target = isOn
        action.run {
            defer { target = nil }
            if isOn {
                try await push.enable(user.id)
                // Confirme sur l'appareil que tout fonctionne.
                if push.isEnabled { await quietly { try await push.test() } }
            } else {
                try await push.disable()
            }
        }
    }

    private func openSettings() {
        if let url = URL(string: UIApplication.openNotificationSettingsURLString) { UIApplication.shared.open(url) }
    }
}
