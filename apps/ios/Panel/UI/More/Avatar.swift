import SwiftUI

/// Photo de profil déposée sur Panel, sinon les initiales.
struct Avatar: View {
    @Environment(AppContainer.self) private var container
    @Environment(\.user) private var user
    @State private var photo = Loader<Data>()
    let size: CGFloat

    init(size: CGFloat = 56) {
        self.size = size
    }

    var body: some View {
        ZStack {
            if user.avatarVersion != nil, let image = photo.data.flatMap(UIImage.init) {
                Image(uiImage: image).resizable().scaledToFill()
            } else {
                Text(initials(user.displayName).ifBlank(String(user.displayName.prefix(1)).uppercased()))
                    .font(.system(size: size * 0.4, weight: .semibold, design: .rounded))
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Color.accentColor.gradient)
            }
        }
        .frame(width: size, height: size)
        .clipShape(.circle)
        .accessibilityHidden(true)
        .loads(photo, key: user.avatarVersion) {
            guard let version = user.avatarVersion else { return Data() }
            return try await container.api.file("/api/account/avatar\(query(["v": version]))").data
        }
    }
}
