import Foundation

/// Headless verification hook of the menu bar app (the macOS analog
/// of the iOS SmokeTest): launching with `--smoke` (and optionally
/// `--smoke-base-url=…`) exercises the real REST client against the
/// configured Pi and exits with status 0/1:
///
///   UschiMenuBar.app/Contents/MacOS/UschiMenuBar \
///       --smoke --smoke-base-url=http://klaus.local:3000
///
/// v1 scope: version from GET /api/status, module switch via REST and
/// one text message. Delivery is proven on the Pi side (journalctl of
/// uschi2026), not in the app.
enum MenuBarSmoke {
    static func run() async -> Int32 {
        let client = UschiClient(baseURL: baseURLFromArguments())
        print("SMOKE: base URL \(client.baseURL.absoluteString)")

        guard let version = await client.fetchVersion() else {
            print("SMOKE FAILED: no version from GET /api/status")
            return 1
        }
        print("SMOKE: uschi v\(version)")

        do {
            try await client.startService("draw")
            print("SMOKE: startservice draw ok")
        } catch {
            print("SMOKE FAILED: startservice draw: \(error)")
            return 1
        }

        do {
            let delivered = try await client.sendMessage(MessageBody(
                data: "Hallo vom Mac!",
                font: "5x8",
                align: "center",
                color: "#FFFFFF"
            ))
            guard delivered else {
                print("SMOKE FAILED: message delivered:false")
                return 1
            }
            print("SMOKE: message delivered:true")
        } catch {
            print("SMOKE FAILED: message: \(error)")
            return 1
        }

        print("SMOKE OK")
        return 0
    }

    private static func baseURLFromArguments() -> URL {
        let prefix = "--smoke-base-url="
        for argument in CommandLine.arguments.dropFirst() where argument.hasPrefix(prefix) {
            if let url = UschiClient.sanitizedBaseURL(String(argument.dropFirst(prefix.count))) {
                return url
            }
        }
        return SettingsStore.storedBaseURL ?? SettingsStore.fallbackURL
    }
}
