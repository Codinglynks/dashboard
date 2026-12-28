import ImageIO
import PhotosUI
import SwiftUI

struct AccountSettings: View {
    @Environment(AppContainer.self) private var container
    @Environment(\.user) private var user
    @State private var account = Loader<AccountInfo>()
    @State private var confirmation: Confirmation?

    var body: some View {
        Form {
            ProfileFields()
            LoaderContent(account) { info in
                IdentityRows(identities: info.identities, confirmation: $confirmation) { await account.reload() }
                PasswordFields(account: info) { await account.reload() }
                TotpFields(account: info, isAdmin: user.isAdmin) { await account.reload() }
                OtherSessions(confirmation: $confirmation)
            }
            Section {
                Link(destination: container.privacyURL) {
                    HStack(spacing: 12) {
                        IconBadge("hand.raised.fill", color: .blue)
                        RowText("Politique de confidentialité", text: "Ce que Panel fait de vos données")
                        Image(systemName: "arrow.up.right").foregroundStyle(.secondary).accessibilityHidden(true)
                    }
                }
                .foregroundStyle(.primary)
            }
        }
        .confirms($confirmation)
        .loads(account) { try await container.api.get("/api/account") }
    }
}

private struct ProfileFields: View {
    private static let nameLength = 60

    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    @Environment(\.user) private var user
    @State private var name: String?
    @State private var picked: PhotosPickerItem?
    @State private var photo = FormAction()
    @State private var renaming = FormAction()

    private var shownName: Binding<String> {
        Binding { name ?? user.displayName } set: { name = String($0.prefix(Self.nameLength)) }
    }

    private var newName: String? {
        guard let name = name?.trimmed, name != user.displayName else { return nil }
        return name
    }

    var body: some View {
        Section {
            VStack(spacing: 12) {
                Avatar(size: 96)
                HStack {
                    PhotosPicker(
                        user.avatarVersion == nil ? "Ajouter une photo" : "Changer la photo", selection: $picked,
                        matching: .images
                    )
                    if user.avatarVersion != nil { Button("Retirer", role: .destructive, action: removePhoto) }
                }
                .buttonStyle(.bordered)
                .buttonBorderShape(.capsule)
                .disabled(photo.isBusy)
            }
            .frame(maxWidth: .infinity)
            .listRowBackground(Color.clear)
            FormError(photo.error)
        }
        .onChange(of: picked) { _, item in
            if let item { sendPhoto(item) }
        }
        Section {
            LabeledContent("Nom affiché") {
                TextField("Nom affiché", text: shownName).multilineTextAlignment(.trailing).textContentType(.name)
            }
            FormError(renaming.error)
        }
        if let newName {
            Section {
                SubmitButton("Enregistrer le nom", isBusy: renaming.isBusy) { rename(newName) }.disabled(newName.isEmpty)
            }
        }
    }

    private func sendPhoto(_ item: PhotosPickerItem) {
        picked = nil
        photo.run {
            guard let data = try? await item.loadTransferable(type: Data.self) else { throw unreadablePhoto }
            let image = try await squarePhoto(data)
            let result: AvatarResult = try await container.api.put("/api/account/avatar", ["dataUrl": .string(image)])
            container.session.updateUser { $0.avatarVersion = result.avatarVersion }
        }
    }

    private func removePhoto() {
        photo.run {
            try await container.api.delete("/api/account/avatar")
            container.session.updateUser { $0.avatarVersion = nil }
        }
    }

    private func rename(_ next: String) {
        renaming.run {
            try await container.api.patch("/api/account/profile", ["displayName": .string(next)])
            container.session.updateUser { $0.displayName = next }
            name = nil
            notifier.show("Nom enregistré.", icon: "checkmark.circle.fill")
        }
    }
}

private struct IdentityRows: View {
    @Environment(AppContainer.self) private var container
    @Environment(\.user) private var user
    let identities: [Identity]
    @Binding var confirmation: Confirmation?
    let onChange: () async -> Void

    var body: some View {
        Section("Méthodes de connexion") {
            ForEach(identities) { identity in
                HStack(spacing: 12) {
                    IconBadge(style(identity).icon, color: style(identity).color)
                    RowText(style(identity).label, text: identity.label)
                    // La dernière méthode reste : sans elle, plus aucune connexion possible.
                    if identities.count > 1 {
                        Button("Retirer \(style(identity).label)", systemImage: "trash", role: .destructive) { ask(identity) }
                            .labelStyle(.iconOnly)
                            .buttonStyle(.borderless)
                            .frame(minWidth: 44, minHeight: 44)
                    }
                }
            }
        }
    }

    private func style(_ identity: Identity) -> (label: String, icon: String, color: Color) {
        switch identity.provider {
        case "password": ("Identifiant et mot de passe", "key.fill", .gray)
        case "google": ("Google", "envelope.fill", .red)
        case "ecoledirecte": ("École Directe", "graduationcap.fill", .blue)
        default: (identity.provider, "person.fill", .gray)
        }
    }

    private func ask(_ identity: Identity) {
        confirmation = Confirmation(
            title: "Retirer cette méthode ?",
            text: "Vous ne pourrez plus vous connecter à Panel de cette façon.",
            confirm: "Retirer"
        ) {
            try await container.api.delete("/api/account/identities/\(encode(identity.id))")
            await onChange()
            // École Directe ou Google retiré : ses pages disparaissent aussi.
            if identity.provider != "password" { try await container.integrations.load(user.id) }
        }
    }
}

private struct OtherSessions: View {
    @Environment(AppContainer.self) private var container
    @Environment(Notifier.self) private var notifier
    @Binding var confirmation: Confirmation?

    var body: some View {
        Section("Appareils") {
            Button("Déconnecter mes autres appareils") {
                confirmation = Confirmation(
                    title: "Déconnecter vos autres appareils ?", text: "Vous resterez connecté ici.", confirm: "Déconnecter"
                ) {
                    try await container.api.post("/api/account/sessions/revoke-others")
                    notifier.show("Les autres sessions ont été fermées.", icon: "checkmark.circle.fill")
                }
            }
        }
    }
}

// MARK: - Photo de profil

private let unreadablePhoto = ApiError(status: 0, code: "avatar_read", message: "Impossible de lire cette image.")

/// Carré de 256 px recadré au centre, en JPEG : la photo d'origine et sa position ne quittent pas l'appareil.
@concurrent
private func squarePhoto(_ data: Data) async throws -> String {
    let side = 256.0
    guard data.count <= 10 * 1024 * 1024 else {
        throw ApiError(status: 0, code: "avatar_size", message: "Image trop lourde (10 Mo au plus).")
    }
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
          let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
          let width = properties[kCGImagePropertyPixelWidth] as? Double,
          let height = properties[kCGImagePropertyPixelHeight] as? Double,
          min(width, height) > 0
    else { throw unreadablePhoto }
    // Lue en petit : une photo de 48 Mpx ne remplit pas la mémoire.
    let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: Int(min(4096, side * 2 * max(width, height) / min(width, height))),
    ]
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { throw unreadablePhoto }
    let scale = side / Double(min(image.width, image.height))
    let size = CGSize(width: Double(image.width) * scale, height: Double(image.height) * scale)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    let square = UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format)
    let jpeg = square.jpegData(withCompressionQuality: 0.85) { context in
        // Un PNG transparent devient un JPEG lisible.
        UIColor.white.setFill()
        context.fill(CGRect(x: 0, y: 0, width: side, height: side))
        let origin = CGPoint(x: (side - size.width) / 2, y: (side - size.height) / 2)
        UIImage(cgImage: image).draw(in: CGRect(origin: origin, size: size))
    }
    return "data:image/jpeg;base64,\(jpeg.base64EncodedString())"
}
