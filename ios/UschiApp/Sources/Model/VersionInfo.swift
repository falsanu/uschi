import Foundation

/// The two versions every native surface shows: the app's own marketing
/// version (App-ID) and the Uschi version running on the Pi (UschiID,
/// GET /api/status, issue #44). Both are bumped in lockstep per ADR-0004,
/// so a mismatch means one side was not updated yet - the surfaces then
/// highlight both values gently in the design's warning color (orange).
enum VersionInfo {
    /// The app's marketing version (CFBundleShortVersionString); nil
    /// when the bundle does not carry one.
    static func appVersion(bundle: Bundle = .main) -> String? {
        guard let raw = bundle.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String,
              !raw.trimmingCharacters(in: .whitespaces).isEmpty
        else { return nil }
        return raw.trimmingCharacters(in: .whitespaces)
    }

    /// Only a real mismatch highlights: an unknown version on either
    /// side (Pi unreachable, no bundle version) stays neutral.
    static func isOutOfSync(app: String?, server: String?) -> Bool {
        guard let app, let server, !app.isEmpty, !server.isEmpty else { return false }
        return app != server
    }
}
