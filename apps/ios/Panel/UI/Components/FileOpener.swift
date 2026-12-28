import QuickLook
import SwiftUI

/// Ouvre les fichiers de Panel dans l'aperçu du système, d'où ils se partagent et s'enregistrent.
@MainActor
@Observable
final class FileOpener {
    var preview: URL?
    /// Fichier en cours de téléchargement.
    private(set) var loading: String?

    func open(_ path: String, name: String, _ container: AppContainer, _ notifier: Notifier) {
        guard loading == nil else { return }
        loading = path
        notifier.run {
            defer { self.loading = nil }
            let file = try await container.api.file(path)
            do {
                self.preview = try container.files.save(file.data, name: name)
            } catch {
                throw ApiError(status: 0, code: "file", message: "Le fichier n’a pas pu être enregistré")
            }
        }
    }
}

extension View {
    /// Aperçu des fichiers ouverts par les pages de cette branche ; à poser à la racine et sur chaque feuille qui en ouvre.
    func previewsFiles() -> some View { modifier(FilePreview()) }
}

private struct FilePreview: ViewModifier {
    @State private var opener = FileOpener()

    func body(content: Content) -> some View {
        content.environment(opener).quickLookPreview($opener.preview)
    }
}

/// Pièce jointe ou document : une ligne qui s'ouvre au toucher.
struct FileRow: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    @Environment(FileOpener.self) private var opener
    let path: String
    let name: String
    var detail: String?

    var body: some View {
        Button {
            opener.open(path, name: name.ifBlank("Document"), container, notifier)
        } label: {
            Label {
                HStack {
                    RowText(name.ifBlank("Document"), text: detail)
                    if opener.loading == path { ProgressView() }
                }
            } icon: {
                Image(systemName: "paperclip")
            }
        }
        .foregroundStyle(.primary)
        .accessibilityHint("Ouvrir le fichier")
    }
}

/// Fichier d'un devoir, d'un message ou des documents de l'école.
struct SchoolFileRow: View {
    @Environment(AppContainer.self) private var container
    let file: SchoolDocument
    var homework: Int?

    var body: some View {
        FileRow(
            path: container.school.filePath(file, homework: homework), name: file.libelle, detail: dateOf(file.date).map { fmtDate($0) }
        )
    }
}
