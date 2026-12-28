import SwiftUI

/// Ce qui s'affiche de soi-même à l'ouverture, une chose à la fois : annonces des administrateurs (les urgentes d'abord,
/// dans l'ordre de l'API), puis nouveautés de la version installée.
struct StartupHost<Content: View>: View {
    private enum Item: Identifiable {
        case announcement(Announcement, position: Int?, total: Int)
        case release(Release)

        var id: String {
            switch self {
            case .announcement(let announcement, _, _): "a\(announcement.id)"
            case .release(let release): "r\(release.tag)"
            }
        }
    }

    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    @Environment(\.scenePhase) private var phase
    @State private var announcements: Announcements?
    @State private var release: ReleaseResponse?
    @State private var item: Item?
    @State private var read = 0
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(spacing: 0) {
            // Une annonce urgente qui expire pendant que l'application est ouverte quitte le bandeau.
            TimelineView(.periodic(from: .now, by: 60)) { context in
                UrgentBanner(announcements: urgent(at: context.date)) { item = .announcement($0, position: nil, total: 0) }
            }
            .fixedSize(horizontal: false, vertical: true)
            content()
        }
        .task(id: phase == .active) {
            guard phase == .active else { return }
            await quietly { announcements = try await container.api.get("/api/announcements") }
            await quietly { release = try await container.api.get("/api/app/release") }
            showNext()
        }
        .sheet(item: $item, onDismiss: showNext) { item in
            switch item {
            case .announcement(let announcement, let position, let total):
                AnnouncementSheet(announcement: announcement, position: position, total: total)
                    .onDisappear { if position != nil { markRead(announcement) } }
            case .release(let release):
                NewReleaseSheet(release: release).onDisappear { markSeen(release) }
            }
        }
        .onChange(of: container.connectivity.state.offline) { _, offline in
            // Hors ligne, la barre du bas l'indique déjà.
            if !offline { notifier.show("Connexion rétablie.", icon: "wifi") }
        }
    }

    private func urgent(at date: Date) -> [Announcement] {
        (announcements?.urgent ?? []).filter { announcement in announcement.expiresAt.map { instantOf($0) > date } ?? true }
    }

    private func showNext() {
        guard item == nil else { return }
        let queue = announcements?.unread ?? []
        if let next = queue.first {
            item = .announcement(next, position: read + 1, total: queue.count + read)
        } else if let release, release.unread, let version = release.release, includesRelease(appVersion, version.version) {
            item = .release(version)
        }
    }

    private func markRead(_ announcement: Announcement) {
        guard announcements?.unread.first?.id == announcement.id else { return }
        announcements?.unread.removeFirst()
        read += 1
        Task { await quietly { try await container.api.post("/api/announcements/\(encode(announcement.id))/read") } }
    }

    private func markSeen(_ version: Release) {
        guard release?.unread == true else { return }
        release?.unread = false
        Task { await quietly { try await container.api.post("/api/app/release/seen", ["tag": .string(version.tag)]) } }
    }
}

var appVersion: String { Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0" }

/// Annonces urgentes encore actives, gardées en haut de l'application.
private struct UrgentBanner: View {
    let announcements: [Announcement]
    let onOpen: (Announcement) -> Void

    var body: some View {
        VStack(spacing: 0) {
            ForEach(announcements) { announcement in
                Button {
                    onOpen(announcement)
                } label: {
                    HStack(spacing: 12) {
                        Image(systemName: "exclamationmark.bubble.fill").foregroundStyle(.red)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Urgent · \(announcement.title)").font(.subheadline.weight(.semibold))
                            Text(announcement.message).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .frame(minHeight: 44)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                Divider()
            }
        }
        .background(Color.red.opacity(0.14), ignoresSafeAreaEdges: .top)
    }
}

/// Annonce des administrateurs. Une annonce urgente ne se ferme qu'avec son bouton.
private struct AnnouncementSheet: View {
    @Environment(AppContainer.self) private var container
    @Environment(\.dismiss) private var dismiss
    let announcement: Announcement
    let position: Int?
    let total: Int

    private var level: (label: String, icon: String, color: Color) {
        switch announcement.level {
        case "urgent": ("Urgent", "exclamationmark.bubble.fill", .red)
        case "important": ("Important", "exclamationmark.triangle.fill", .orange)
        default: ("Information", "megaphone.fill", .accentColor)
        }
    }

    private var details: String {
        [
            level.label,
            position.flatMap { total > 1 ? "Annonce \($0) sur \(total)" : nil },
            fmtDateTime(announcement.createdAt, container.planner.state.zone),
        ].compactMap(\.self).joined(separator: " · ")
    }

    private var button: String {
        if announcement.isUrgent { return "J’ai compris" }
        return position.map { $0 < total } == true ? "Suivante" : "Fermer"
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Image(systemName: level.icon).font(.largeTitle).foregroundStyle(level.color).accessibilityHidden(true)
                Text(announcement.title).font(.title2.bold()).accessibilityAddTraits(.isHeader)
                Text(details).font(.subheadline).foregroundStyle(.secondary)
                Text(announcement.message).textSelection(.enabled)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(24)
        }
        .scrollBounceBehavior(.basedOnSize)
        .safeAreaBar(edge: .bottom) { SubmitButton(button) { dismiss() }.padding(.horizontal, 24).padding(.bottom, 12) }
        .presentationDetents([.medium, .large])
        .interactiveDismissDisabled(announcement.isUrgent)
    }
}
