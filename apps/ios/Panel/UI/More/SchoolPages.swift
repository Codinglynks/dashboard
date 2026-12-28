import SwiftUI

/// Page de l'école en lecture seule : une seule lecture, ses erreurs et la reconnexion.
private struct SchoolPage<Value: Sendable, Content: View>: View {
    @Environment(\.linked) private var linked
    @State private var loader = Loader<Value>()
    private let title: String
    private let what: String
    private let read: () async throws -> Value
    private let content: (Value) -> Content

    init(
        _ title: String, what: String, read: @escaping () async throws -> Value,
        @ViewBuilder content: @escaping (Value) -> Content
    ) {
        self.title = title
        self.what = what
        self.read = read
        self.content = content
    }

    var body: some View {
        Group {
            if linked.school.linked { page } else { List { SchoolLinkPrompt(what) } }
        }
        .readableWidth()
        .navigationTitle(title)
        .navigationSubtitle(linked.school.linked ? linked.source.label : "")
        .navigationBarTitleDisplayMode(.inline)
    }

    private var page: some View {
        List {
            if let data = loader.data {
                SchoolReconnect()
                content(data)
            } else if let error = loader.error {
                SchoolFailure(error: error) { await loader.reload() }
            } else {
                SkeletonRows()
            }
        }
        .refreshable { await loader.reload() }
        .loads(loader, key: linked.schoolReady, read)
    }
}

// MARK: - Documents

struct DocumentsView: View {
    @Environment(AppContainer.self) private var container

    init() {}

    var body: some View {
        SchoolPage("Documents", what: "vos documents") {
            try await container.school.documents()
        } content: { documents in
            DocumentSections(documents: documents)
        }
    }
}

private struct DocumentSections: View {
    private struct Category: Identifiable {
        let title: String
        let files: [SchoolDocument]
        var id: String { title }
    }

    let documents: SchoolDocuments

    private var categories: [Category] {
        [
            Category(title: "Factures", files: documents.factures),
            Category(title: "Documents administratifs", files: documents.administratifs),
            Category(title: "Notes", files: documents.notes),
            Category(title: "Vie scolaire", files: documents.viescolaire),
            Category(title: "Documents entreprise", files: documents.entreprises),
        ].filter { !$0.files.isEmpty }
    }

    var body: some View {
        let categories = self.categories
        if categories.isEmpty { MessageView(icon: "doc.text", title: "Aucun document disponible") }
        ForEach(categories) { category in
            Section(category.title) {
                ForEach(Array(category.files.enumerated()), id: \.offset) { _, file in SchoolFileRow(file: file) }
            }
        }
    }
}

// MARK: - Vie scolaire

struct SchoolLifeView: View {
    @Environment(AppContainer.self) private var container

    init() {}

    var body: some View {
        SchoolPage("Vie scolaire", what: "vos absences et sanctions") {
            try await container.school.schoolLife()
        } content: { life in
            LifeSections(life: life)
        }
    }
}

private extension SchoolLifeItem {
    func isA(_ type: String) -> Bool { typeElement.localizedCaseInsensitiveContains(type) }
}

private struct LifeGroup: Identifiable {
    let title: String
    let items: [SchoolLifeItem]
    var id: String { title }
}

private struct LifeSections: View {
    let life: SchoolLife

    private var groups: [LifeGroup] {
        let absences = life.absencesRetards
        let sanctions = life.sanctionsEncouragements
        return [
            LifeGroup(title: "Retards", items: absences.filter { $0.isA("retard") }),
            LifeGroup(title: "Absences", items: absences.filter { !$0.isA("retard") }),
            LifeGroup(title: "Sanctions", items: sanctions.filter { !$0.isA("incident") }),
            LifeGroup(title: "Incidents", items: sanctions.filter { $0.isA("incident") }),
        ]
    }

    var body: some View {
        let groups = self.groups
        Section { LifeFigures(groups: groups) }
        if groups.allSatisfy(\.items.isEmpty) {
            MessageView(icon: "checkmark.seal", title: "Rien à signaler cette année")
        }
        ForEach(groups.filter { !$0.items.isEmpty }) { group in
            Section(group.title) {
                ForEach(Array(group.items.enumerated()), id: \.offset) { _, item in LifeRow(item: item) }
            }
        }
    }
}

/// Nombre d'éléments de chaque sorte.
private struct LifeFigures: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    let groups: [LifeGroup]

    var body: some View {
        if typeSize.isAccessibilitySize {
            ForEach(groups) { LabeledContent($0.title, value: "\($0.items.count)") }
        } else {
            HStack(spacing: 8) {
                ForEach(groups) { group in
                    VStack(spacing: 2) {
                        Text("\(group.items.count)").font(.title.weight(.semibold)).monospacedDigit()
                        Text(group.title)
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                    }
                    .frame(maxWidth: .infinity)
                    .accessibilityElement(children: .combine)
                }
            }
            .padding(.vertical, 4)
        }
    }
}

private struct LifeRow: View {
    let item: SchoolLifeItem

    private var details: [String] {
        [
            item.motif.nonBlank.map { "Motif : \($0)" },
            item.aFaire.nonBlank.map { "À faire : \($0)" },
            item.commentaire.nonBlank,
            item.par.nonBlank.map { "Par \($0)" },
        ].compactMap(\.self)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if let date = item.displayDate.nonBlank {
                Text(capitalized(date)).font(.footnote).foregroundStyle(.secondary)
            }
            Text(item.libelle.ifBlank(item.typeElement)).font(.headline)
            ForEach(details, id: \.self) { Text($0).font(.subheadline) }
            if item.isA("absence") || item.isA("retard") {
                Tag(item.justifie ? "Justifié" : "Non justifié", color: item.justifie ? .green : .red).padding(.top, 4)
            }
        }
        .padding(.vertical, 4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}
