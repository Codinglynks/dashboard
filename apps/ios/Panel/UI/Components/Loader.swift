import SwiftUI

/// Lecture affichée par un écran : donnée, erreur, chargement et nouvel essai.
///
///     @State private var life = Loader<SchoolLife>()
///     List { LoaderContent(life) { data in … } }
///         .loads(life) { try await container.school.schoolLife() }
@MainActor
@Observable
final class Loader<Value: Sendable> {
    var data: Value?
    private(set) var error: ApiError?
    private(set) var isLoading = true

    @ObservationIgnored private var key: AnyHashable?
    @ObservationIgnored private var read: (() async throws -> Value)?
    @ObservationIgnored private var run = 0

    /// Nouvelle lecture alors qu'une donnée est déjà affichée.
    var isUpdating: Bool { isLoading && data != nil }

    /// Lit la donnée une fois par clé : revenir sur la page ne la relit pas.
    func load(_ key: AnyHashable, _ read: @escaping () async throws -> Value) async {
        self.read = read
        if self.key != key {
            self.key = key
            data = nil
            error = nil
        } else if data != nil {
            return
        }
        await reload()
    }

    func reload() async {
        guard let read else { return }
        run += 1
        let current = run
        isLoading = true
        do {
            let value = try await read()
            guard current == run else { return }
            data = value
            error = nil
        } catch {
            // Écran fermé pendant la lecture : elle reprendra à son retour.
            guard current == run, let error = error as? ApiError else { return }
            self.error = error
        }
        isLoading = false
    }
}

extension View {
    /// Lit `loader` à l'affichage et quand `key` change, puis de nouveau au retour de la connexion si la lecture a échoué.
    func loads<Value>(
        _ loader: Loader<Value>,
        key: some Hashable & Sendable = 0,
        _ read: @escaping () async throws -> Value
    ) -> some View {
        modifier(LoaderModifier(loader: loader, key: AnyHashable(key), read: read))
    }
}

private struct LoaderModifier<Value: Sendable>: ViewModifier {
    @Environment(AppContainer.self) private var container
    let loader: Loader<Value>
    let key: AnyHashable
    let read: () async throws -> Value

    func body(content: Content) -> some View {
        content
            .task(id: key) { await loader.load(key, read) }
            .onChange(of: container.connectivity.returns) {
                if loader.error != nil { Task { await loader.reload() } }
            }
    }
}

/// Action lancée par un bouton : occupée, puis réussie ou refusée avec son message.
@MainActor
@Observable
final class FormAction {
    private(set) var isBusy = false
    var error: String?

    func run(_ block: @escaping () async throws -> Void) {
        guard !isBusy else { return }
        isBusy = true
        error = nil
        Task {
            do {
                try await block()
            } catch is CancellationError {
                // Fermé en cours de route : rien à dire.
            } catch {
                self.error = error.userMessage
            }
            isBusy = false
        }
    }
}
