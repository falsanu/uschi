import SwiftUI

private struct UschiClientKey: EnvironmentKey {
    static let defaultValue = UschiClient(baseURL: SettingsStore.fallbackURL)
}

extension EnvironmentValues {
    var uschiClient: UschiClient {
        get { self[UschiClientKey.self] }
        set { self[UschiClientKey.self] = newValue }
    }
}
