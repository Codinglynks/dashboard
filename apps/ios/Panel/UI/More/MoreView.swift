import SwiftUI

struct MoreView: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    @Environment(\.linked) private var linked
    @Environment(\.user) private var user
    @State private var confirmation: Confirmation?

    init() {}

    var body: some View {
        List {
            Section {
                NavigationLink(value: Route.settingsSection("compte")) { ProfileRow() }
            }
            if linked.school.students.count > 1 {
                Section("Élève") { ForEach(linked.school.students) { student($0) } }
            }
            if linked.school.linked {
                Section(linked.source.label) { schoolPages }
            }
            Section("Panel") { panelPages }
            Section {
                Button("Se déconnecter", role: .destructive, action: askLogout)
            }
        }
        .navigationTitle("Plus")
        .readableWidth()
        .showsActivity()
        .confirms($confirmation)
    }

    private func student(_ student: Student) -> some View {
        let isChosen = student.id == linked.school.selectedStudentId
        return Button {
            if !isChosen { select(student) }
        } label: {
            HStack {
                RowText(student.name, text: student.className)
                if isChosen { Image(systemName: "checkmark").fontWeight(.semibold).foregroundStyle(.tint) }
            }
        }
        .foregroundStyle(.primary)
        .accessibilityAddTraits(isChosen ? .isSelected : [])
    }

    @ViewBuilder private var schoolPages: some View {
        NavigationLink(value: Route.messages) {
            SettingLabel("Messagerie", icon: "bubble.left.and.bubble.right.fill", color: .green)
        }
        NavigationLink(value: Route.schoolLife) {
            SettingLabel(
                "Vie scolaire", text: "Absences, retards et sanctions", icon: "clock.badge.exclamationmark.fill",
                color: .orange
            )
        }
        NavigationLink(value: Route.documents) {
            SettingLabel("Documents", icon: "doc.text.fill", color: .blue)
        }
    }

    @ViewBuilder private var panelPages: some View {
        // Sans école, Gmail a son propre onglet.
        if linked.school.linked, linked.gmailAvailable {
            NavigationLink(value: Route.gmail) { SettingLabel("Gmail", icon: "envelope.fill", color: .red) }
        }
        NavigationLink(value: Route.settings) {
            SettingLabel("Paramètres", icon: "gearshape.fill", color: .gray)
        }
        if user.isAdmin {
            Button(action: openAdmin) {
                ExternalRow {
                    SettingLabel(
                        "Administration", text: "Dans le navigateur", icon: "wrench.and.screwdriver.fill",
                        color: .indigo
                    )
                }
            }
            .foregroundStyle(.primary)
        }
        NavigationLink(value: Route.patchNotes) {
            SettingLabel("Nouveautés", icon: "megaphone.fill", color: .pink)
        }
        Link(destination: container.privacyURL) {
            ExternalRow { SettingLabel("Politique de confidentialité", icon: "hand.raised.fill", color: .blue) }
        }
        .foregroundStyle(.primary)
    }

    private func select(_ student: Student) {
        notifier.run { try await container.integrations.selectStudent(user.id, student.id) }
    }

    private func openAdmin() {
        notifier.run { try await container.openSignedIn(to: "admin") }
    }

    private func askLogout() {
        confirmation = Confirmation(
            title: "Se déconnecter ?",
            text: "Les données enregistrées sur cet appareil seront effacées.",
            confirm: "Se déconnecter"
        ) {
            try await container.session.logout()
        }
    }
}

private struct ProfileRow: View {
    @Environment(\.linked) private var linked
    @Environment(\.user) private var user

    var body: some View {
        HStack(spacing: 16) {
            Avatar(size: 60)
            VStack(alignment: .leading, spacing: 2) {
                Text(user.displayName).font(.title3.weight(.semibold))
                Text(linked.student?.className ?? "Compte et sécurité").font(.subheadline).foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }
}

/// Ligne qui sort de l'application.
struct ExternalRow<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        HStack {
            content()
            Spacer(minLength: 0)
            Image(systemName: "arrow.up.right")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.tertiary)
                .accessibilityHidden(true)
        }
        .contentShape(.rect)
    }
}
