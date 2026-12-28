import SwiftUI

struct ConnectionsSettings: View {
    @Environment(\.linked) private var linked
    @State private var form: School?
    @State private var confirmation: Confirmation?

    var body: some View {
        Form {
            Section { Hint("Vos identifiants et jetons sont chiffrés avant d’être enregistrés.") }
            SchoolConnection(
                school: .ecoleDirecte, status: linked.ecoleDirecte, isAvailable: linked.config.edServerEnabled, form: $form,
                confirmation: $confirmation
            )
            if linked.config.pronoteEnabled || linked.pronote.linked {
                SchoolConnection(
                    school: .pronote, status: linked.pronote, isAvailable: linked.config.pronoteEnabled, form: $form,
                    confirmation: $confirmation
                )
            }
            if linked.google.enabled {
                GoogleConnection(confirmation: $confirmation)
                if linked.google.gmailEnabled { AiConnection(confirmation: $confirmation) }
            }
        }
        .confirms($confirmation)
        .sheet(item: $form) { school in
            if school == .pronote {
                PronoteSheet(status: linked.pronote)
            } else {
                EcoleDirecteSheet(status: linked.ecoleDirecte)
            }
        }
    }
}

extension School: Identifiable {}

// MARK: - École Directe et Pronote

private func formTitle(_ school: School, _ status: SchoolStatus) -> String {
    status.linked ? "Se reconnecter à \(school.label)" : "Rattacher \(school.label)"
}

private struct EcoleDirecteSheet: View {
    @Environment(\.dismiss) private var dismiss
    let status: SchoolStatus
    @State private var signIn: SchoolSignIn

    init(status: SchoolStatus) {
        self.status = status
        _signIn = State(initialValue: SchoolSignIn(.link, passwordSaved: status.passwordSaved))
    }

    var body: some View {
        SheetPage(formTitle(.ecoleDirecte, status)) {
            Form { SchoolFields(signIn) }.schoolSteps(signIn)
        }
        .onChange(of: signIn.isDone) { dismiss() }
    }
}

private struct PronoteSheet: View {
    @Environment(\.dismiss) private var dismiss
    let status: SchoolStatus

    var body: some View {
        SheetPage(formTitle(.pronote, status)) {
            Form { PronoteFields(known: status) { dismiss() } }
        }
    }
}

private struct SchoolConnection: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    @Environment(\.linked) private var linked
    @Environment(\.user) private var user
    let school: School
    let status: SchoolStatus
    let isAvailable: Bool
    @Binding var form: School?
    @Binding var confirmation: Confirmation?

    @State private var sync = FormAction()

    var body: some View {
        Section(school.label) {
            if school == .pronote, linked.ecoleDirecte.linked {
                Notice(
                    """
                    École Directe est rattaché : c’est lui qui est affiché. Pour utiliser Pronote, retirez École Directe dans \
                    Compte et sécurité.
                    """,
                    tone: .info
                )
            }
            if status.linked {
                account
            } else if isAvailable {
                Button("Rattacher \(school.label)", systemImage: "link") { form = school }
            } else {
                Hint("Le rattachement n’est pas disponible sur cette instance.")
            }
        }
        if status.linked, status.students.count > 1 { students }
    }

    @ViewBuilder private var account: some View {
        if status.needsReauth {
            Notice("La session \(school.label) a expiré.", action: "Se reconnecter") { form = school }
        }
        ActionRow(
            title: "Compte", icon: "person.fill", color: .blue, text: status.displayName ?? status.username ?? "Rattaché"
        )
        if let url = status.url { ActionRow(title: "Espace", icon: "link", color: .gray, text: url) }
        if school == linked.source, !status.needsReauth {
            ActionRow(
                title: "Dernière synchronisation", icon: "arrow.triangle.2.circlepath", color: .green, text: lastSync,
                action: "Actualiser", isBusy: sync.isBusy, onAction: synchronize
            )
        }
        if status.passwordSaved {
            ActionRow(
                title: "Mot de passe enregistré", icon: "key.fill", color: .gray, text: "Reconnexion automatique",
                action: "Oublier", onAction: forgetPassword
            )
        }
        if !status.needsReauth {
            ActionRow(
                title: "Se reconnecter", icon: "arrow.clockwise", color: .orange,
                text: "Avec un nouveau mot de passe, par exemple", action: "Ouvrir"
            ) { form = school }
        }
        if school == .pronote {
            ActionRow(title: "Détacher \(school.label)", icon: "minus", color: .red, action: "Détacher", onAction: askUnlink)
        }
        if let error = sync.error { Notice(error, tone: .error) }
    }

    private var students: some View {
        Section("Élève affiché") {
            ForEach(status.students) { student in
                let isChosen = student.id == status.selectedStudentId
                Button {
                    if !isChosen, school == linked.source { select(student) }
                } label: {
                    HStack {
                        RowText(student.name, text: student.className)
                        if isChosen { Image(systemName: "checkmark").fontWeight(.semibold).foregroundStyle(.tint) }
                    }
                }
                .foregroundStyle(.primary)
                .accessibilityAddTraits(isChosen ? .isSelected : [])
            }
        }
    }

    private var lastSync: String {
        status.lastSyncAt.map { fmtDateTime($0, container.planner.state.zone) } ?? "Jamais"
    }

    private func synchronize() {
        sync.run {
            let result = try await container.school.sync()
            try await container.integrations.reloadSchools(user.id)
            let plural = result.grades > 1 ? "s" : ""
            notifier.show("\(result.grades) note\(plural) synchronisée\(plural).", icon: "checkmark.circle.fill")
        }
    }

    private func forgetPassword() {
        notifier.run {
            try await container.api.delete("/api/ecoledirecte/password")
            try await container.integrations.reloadSchools(user.id)
            notifier.show("Mot de passe oublié.", icon: "checkmark.circle.fill")
        }
    }

    private func select(_ student: Student) {
        notifier.run { try await container.integrations.selectStudent(user.id, student.id) }
    }

    private func askUnlink() {
        confirmation = Confirmation(
            title: "Détacher \(school.label) ?",
            text: "Ses données enregistrées par Panel seront supprimées. Vous pourrez le rattacher plus tard.",
            confirm: "Détacher"
        ) {
            try await container.api.delete("/api/\(school.id)")
            try await container.integrations.reloadSchools(user.id)
        }
    }
}

// MARK: - Google

enum GoogleFeature: CaseIterable {
    case calendar, gmail, send, modify

    var label: String {
        switch self {
        case .calendar: "Google Agenda"
        case .gmail: "Gmail (lecture)"
        case .send: "Gmail (envoi)"
        case .modify: "Gmail (modification)"
        }
    }

    var help: String {
        switch self {
        case .calendar: "Affiche votre agenda, calcule vos créneaux libres et y place vos tâches."
        case .gmail: "Liste vos mails récents et non lus. Leur contenu n’est jamais enregistré."
        case .send: "Envoyer et répondre depuis Panel. Optionnel."
        case .modify: "Archiver, classer, supprimer et marquer comme lu. Optionnel."
        }
    }

    var icon: String {
        switch self {
        case .calendar: "calendar"
        case .gmail: "envelope.fill"
        case .send: "paperplane.fill"
        case .modify: "archivebox.fill"
        }
    }

    var color: Color {
        switch self {
        case .calendar: .red
        case .gmail: .blue
        case .send: .green
        case .modify: .orange
        }
    }

    var isOptional: Bool { self == .send || self == .modify }

    func isOn(_ google: GoogleStatus) -> Bool {
        switch self {
        case .calendar: google.features.calendar
        case .gmail: google.features.gmail
        case .send: google.features.send
        case .modify: google.features.modify
        }
    }
}

/// Google refuse ses pages de connexion dans une application : elles s'ouvrent sur le site, déjà connecté.
struct GoogleFeatureRows: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    @Environment(\.linked) private var linked
    @Environment(\.scenePhase) private var phase
    let features: [GoogleFeature]
    var email: String?

    private var google: GoogleStatus { linked.google }

    private var shown: [GoogleFeature] {
        features.filter { feature in
            feature == .calendar || (google.gmailEnabled && (!feature.isOptional || google.features.gmail))
        }
    }

    var body: some View {
        Section {
            if google.needsReauth { Notice("L’accès à Google a expiré ou a été révoqué : reconnectez-le.") }
            if let email { ActionRow(title: "Compte Google", icon: "person.fill", color: .gray, text: email) }
            ForEach(shown, id: \.self) { feature in
                let isActive = feature.isOn(google) && !google.needsReauth
                HStack {
                    ActionRow(
                        title: feature.label, icon: feature.icon, color: feature.color, text: feature.help,
                        action: isActive ? nil : (feature.isOn(google) ? "Reconnecter" : "Connecter"), onAction: connect
                    )
                    if isActive {
                        Image(systemName: "checkmark.circle.fill").foregroundStyle(.green).accessibilityLabel("Activé")
                    }
                }
            }
        } header: {
            Text("Google")
        } footer: {
            Text(
                """
                Panel s’ouvre dans votre navigateur, déjà connecté à votre compte : connectez-y Google, puis revenez ici.
                """
            )
        }
        // Retour du navigateur : ce qui vient d'être autorisé s'affiche.
        .onChange(of: phase, initial: true) { _, phase in
            if phase == .active { Task { await quietly { try await container.integrations.reloadGoogle() } } }
        }
    }

    private func connect() {
        notifier.run { try await container.openSignedIn() }
    }
}

private struct GoogleConnection: View {
    @Environment(AppContainer.self) private var container
    @Environment(\.linked) private var linked
    @Binding var confirmation: Confirmation?

    var body: some View {
        GoogleFeatureRows(features: GoogleFeature.allCases, email: linked.google.email)
        if linked.google.linked {
            Section {
                Button("Révoquer l’accès à Google", role: .destructive) {
                    confirmation = Confirmation(
                        title: "Révoquer l’accès à Google ?",
                        text: """
                        Panel ne pourra plus lire votre agenda ni vos mails. Vos événements et vos mails ne sont pas supprimés.
                        """,
                        confirm: "Révoquer"
                    ) {
                        try await container.api.post("/api/google/revoke")
                        try await container.integrations.reloadGoogle()
                    }
                }
            }
        }
    }
}
