import SwiftUI

/// Feuille qui demande une seule chose avant de continuer.
private struct StepSheet<Field: View>: View {
    let title: String
    let text: String
    let isReady: Bool
    let onSubmit: () async throws -> Void
    let onCancel: () -> Void
    @ViewBuilder let field: () -> Field

    @State private var action = FormAction()

    var body: some View {
        SheetPage(title, canClose: false) {
            Form {
                Section(content: field, footer: { Text(text) })
                FormError(action.error)
            }
            .onSubmit(submit)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Annuler", role: .cancel, action: onCancel) }
                ToolbarItem(placement: .confirmationAction) {
                    if action.isBusy {
                        ProgressView()
                    } else {
                        Button("Valider", action: submit).disabled(!isReady)
                    }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .interactiveDismissDisabled()
    }

    private func submit() {
        if isReady { action.run(onSubmit) }
    }
}

/// Code de l'application d'authentification.
struct CodeSheet: View {
    @Environment(\.dismiss) private var dismiss
    var text = "Saisissez le code à 6 chiffres affiché par votre application d’authentification."
    let onSubmit: (String) async throws -> Void

    @State private var code = ""

    var body: some View {
        StepSheet(
            title: "Authentification à deux facteurs",
            text: text,
            isReady: code.count == 6,
            onSubmit: { try await onSubmit(code) },
            onCancel: { dismiss() }
        ) {
            CodeField(code: $code, opensKeyboard: true)
        }
    }
}

/// Mot de passe redemandé par l'API avant une action sensible.
private struct PasswordPrompt: View {
    let api: PanelApi
    let onResult: (Bool) -> Void

    @State private var password = ""

    var body: some View {
        StepSheet(
            title: "Confirmation du mot de passe",
            text: "Cette action concerne la sécurité de votre compte : saisissez votre mot de passe Panel pour continuer.",
            isReady: !password.isEmpty,
            onSubmit: {
                try await api.post("/api/account/reauth", ["password": .string(password)])
                onResult(true)
            },
            onCancel: { onResult(false) }
        ) {
            PasswordField("Mot de passe", text: $password, opensKeyboard: true)
        }
    }
}

/// Demande le mot de passe au-dessus de ce qui est affiché, feuilles comprises : l'action en attente peut venir de partout.
@MainActor
func askPassword(_ container: AppContainer) async -> Bool {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    guard var top = scenes.flatMap(\.windows).first(where: \.isKeyWindow)?.rootViewController else { return false }
    while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
    return await withCheckedContinuation { continuation in
        var controller: UIViewController?
        let prompt = PasswordPrompt(api: container.api) { confirmed in
            // Fermée une seule fois : la suite de l'action attend cette réponse.
            guard let shown = controller else { return }
            controller = nil
            shown.dismiss(animated: true) { continuation.resume(returning: confirmed) }
        }
        let host = UIHostingController(rootView: prompt.environment(container).environment(Notifier()))
        host.sheetPresentationController?.detents = [.medium(), .large()]
        host.isModalInPresentation = true
        controller = host
        top.present(host, animated: true)
    }
}

/// QCM de double authentification d'École Directe : une seule tentative, une mauvaise réponse peut bloquer le compte.
struct SchoolQuestionSheet: View {
    let challenge: LoginResult
    let onAnswer: (Int) async -> Void

    @State private var choice: Int?
    @State private var action = FormAction()

    var body: some View {
        SheetPage(
            "Authentification à deux facteurs",
            subtitle: nil,
            canClose: !action.isBusy
        ) {
            Form {
                Section {
                    Text(challenge.question ?? "").font(.headline)
                } footer: {
                    Text("École Directe vérifie que c’est bien vous. Une mauvaise réponse peut bloquer votre compte.")
                }
                Section {
                    Picker("Réponse", selection: $choice) {
                        ForEach(Array(challenge.propositions.enumerated()), id: \.offset) { index, label in
                            Text(label).tag(Int?.some(index))
                        }
                    }
                    .pickerStyle(.inline)
                    .labelsHidden()
                }
                Section {
                    SubmitButton("Valider", isBusy: action.isBusy) {
                        if let choice { action.run { await onAnswer(choice) } }
                    }
                    .disabled(choice == nil)
                }
            }
        }
        .interactiveDismissDisabled(action.isBusy)
    }
}
