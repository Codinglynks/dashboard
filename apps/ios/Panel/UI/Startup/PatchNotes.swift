import SwiftUI

/// Notes d'une version, lues dans leur Markdown.
struct ReleaseNotesText: View {
    let release: Release

    private var blocks: [NoteBlock] {
        let commits = release.commits.map { NoteBlock.item($0.title) }
        return parseReleaseNotes(release.notes) + (commits.isEmpty ? [] : [.heading("Commits")] + commits)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let title = release.title.nonBlank { Text(title).font(.title3.weight(.semibold)) }
            ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                switch block {
                case .heading(let text):
                    Text(text).font(.headline).padding(.top, 8).accessibilityAddTraits(.isHeader)
                case .paragraph(let text):
                    Text(text).foregroundStyle(.secondary)
                case .item(let text):
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text("•").accessibilityHidden(true)
                        Text(text)
                    }
                    .foregroundStyle(.secondary)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Nouveautés, ouvertes depuis « Plus ».
struct PatchNotesView: View {
    @Environment(AppContainer.self) private var container
    @State private var loader = Loader<ReleaseResponse>()

    var body: some View {
        List {
            LoaderContent(loader) { data in
                if let release = data.release {
                    Section {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Panel \(release.version)").font(.title.bold())
                            if let date = release.publishedAt {
                                Text(fmtDate(date, container.planner.state.zone)).foregroundStyle(.secondary)
                            }
                        }
                        if !includesRelease(appVersion, release.version) {
                            Notice("Cette version n’est pas encore installée sur cet appareil.", tone: .info)
                        }
                        ReleaseNotesText(release: release).padding(.vertical, 4)
                    }
                } else {
                    MessageView(icon: "megaphone", title: "Aucune version publiée")
                }
            }
        }
        .navigationTitle("Nouveautés")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await loader.reload() }
        .loads(loader) { try await container.api.get("/api/app/release") }
    }
}

/// Notes de la version qui vient d'être installée, montrées une fois.
struct NewReleaseSheet: View {
    @Environment(AppContainer.self) private var container
    @Environment(\.dismiss) private var dismiss
    let release: Release

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text("Panel \(release.version)").font(.largeTitle.bold()).accessibilityAddTraits(.isHeader)
                if let date = release.publishedAt {
                    Text(fmtDate(date, container.planner.state.zone)).foregroundStyle(.secondary)
                }
                ReleaseNotesText(release: release)
            }
            .padding(24)
        }
        .safeAreaBar(edge: .bottom) { SubmitButton("Continuer") { dismiss() }.padding(.horizontal, 24).padding(.bottom, 12) }
        .presentationDetents([.medium, .large])
    }
}
