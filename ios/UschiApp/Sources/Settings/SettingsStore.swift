import Foundation

/// The app's persisted settings. Today only the base URL of the uschi
/// webserver on the Pi (UserDefaults, default http://klaus.local:3000).
@MainActor
final class SettingsStore: ObservableObject {
    // nonisolated: constants are read from nonisolated contexts too
    // (the app init wires the initial base URL into the client)
    nonisolated static let fallbackURL = URL(string: "http://klaus.local:3000")!
    nonisolated static let storageKey = "baseUrl"
    nonisolated static let fallbackString = "http://klaus.local:3000"

    /// The last stored raw base URL, for the client bootstrap in App.init.
    nonisolated static var storedBaseURL: URL? {
        guard let raw = UserDefaults.standard.string(forKey: storageKey) else { return nil }
        return UschiClient.sanitizedBaseURL(raw)
    }

    /// Raw string as typed in the settings screen; persisted on change.
    @Published var baseURLString: String {
        didSet {
            UserDefaults.standard.set(baseURLString, forKey: Self.storageKey)
        }
    }

    /// The sanitized base URL; the fallback when the stored string is invalid.
    var baseURL: URL {
        UschiClient.sanitizedBaseURL(baseURLString) ?? Self.fallbackURL
    }

    init(userDefaults: UserDefaults = .standard) {
        baseURLString = userDefaults.string(forKey: Self.storageKey) ?? Self.fallbackString
    }
}
