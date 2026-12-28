import SwiftUI

@main
struct PanelApp: App {
    @UIApplicationDelegateAdaptor private var delegate: AppDelegate
    @State private var container = PanelApp.makeContainer()

    var body: some Scene {
        WindowGroup {
            #if DEBUG
            if TestLaunch.hostsUnitTests { EmptyView() } else { RootView(container: container) }
            #else
            RootView(container: container)
            #endif
        }
    }

    private static func makeContainer() -> AppContainer {
        #if DEBUG
        if let container = TestLaunch.container() { return container }
        #endif
        return AppContainer(origin: AppContainer.origin)
    }
}
