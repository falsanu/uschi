import Testing
import Foundation
// shared tests compile into both app modules (issue #49)
#if os(iOS)
@testable import UschiApp
#else
@testable import UschiMenuBar
#endif

/// VersionInfo (App-ID vs UschiID): the app version comes from the
/// bundle, and only a real mismatch of both known versions counts as
/// out of sync - unknown versions never highlight.
@Suite
struct VersionInfoTests {
    @Test func appVersionReadsTheBundleMarketingVersion() {
        let bundle = Bundle(path: Bundle.main.bundlePath)!
        // the test runner bundle carries a version or not; the point is
        // the fallback: nil instead of a crash or garbage
        let version = VersionInfo.appVersion(bundle: bundle)
        #expect(version == nil || !version!.isEmpty)
    }

    @Test func outOfSyncRequiresBothVersionsToBeKnown() {
        #expect(VersionInfo.isOutOfSync(app: nil, server: "2.5.0") == false)
        #expect(VersionInfo.isOutOfSync(app: "2.5.0", server: nil) == false)
        #expect(VersionInfo.isOutOfSync(app: "", server: "2.5.0") == false)
        #expect(VersionInfo.isOutOfSync(app: "2.5.0", server: "") == false)
        #expect(VersionInfo.isOutOfSync(app: nil, server: nil) == false)
    }

    @Test func outOfSyncIsAMismatchOfKnownVersions() {
        #expect(VersionInfo.isOutOfSync(app: "2.5.0", server: "2.5.0") == false)
        #expect(VersionInfo.isOutOfSync(app: "2.5.0", server: "2.4.1") == true)
    }
}
