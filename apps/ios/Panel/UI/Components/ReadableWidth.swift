import SwiftUI

extension View {
    /// Sur iPad, une liste garde une largeur agréable à lire, au milieu de l'écran.
    func readableWidth() -> some View { modifier(ReadableWidth()) }
}

private struct ReadableWidth: ViewModifier {
    private static let width: CGFloat = 760

    /// Nil : les marges du système.
    @State private var margin: CGFloat?

    func body(content: Content) -> some View {
        content
            .contentMargins(.horizontal, margin, for: .scrollContent)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width in
                margin = width > Self.width + 80 ? (width - Self.width) / 2 : nil
            }
    }
}
