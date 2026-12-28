import SwiftUI

@main
struct PanelApp: App {
    var body: some Scene {
        WindowGroup {
            ContentUnavailableView("Panel", systemImage: "square.text.square", description: Text("Chargement"))
        }
    }
}
