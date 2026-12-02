import Foundation

/// Headless verification hook: launching the app with `--smoke` (and
/// optionally `--smoke-base-url=…`) exercises the real client and socket
/// implementation against the configured Pi and exits with status 0/1:
///
///   xcrun simctl launch --console-pty --wait-until-exit booted \
///       de.falsanu.uschi --smoke --smoke-base-url=http://klaus.local:3000
///
/// Delivery is proven on the Pi side (journalctl: "Should start service",
/// "Got Message", "Uschi-Webserver received data"), not on the device.
struct SmokeTest {
    static func run() async -> Int32 {
        let baseURL = baseURLFromArguments()
        let client = UschiClient(baseURL: baseURL)
        print("SMOKE: base URL \(baseURL.absoluteString)")

        do {
            try await client.startService("draw")
            print("SMOKE: startservice draw ok")
        } catch {
            print("SMOKE FAILED: startservice draw: \(error)")
            return 1
        }

        do {
            let delivered = try await client.sendMessage(MessageBody(
                data: "Hallo vom iPad!",
                font: "5x8",
                align: "center",
                color: "#FFFFFF"
            ))
            if delivered {
                print("SMOKE: message delivered:true")
            } else {
                print("SMOKE FAILED: message delivered:false")
                return 1
            }
        } catch {
            print("SMOKE FAILED: message: \(error)")
            return 1
        }

        let socket = DrawSocket()
        socket.reconnect(to: baseURL)
        if await waitForSocket(socket, timeout: 8) {
            print("SMOKE: socket connected")
        } else {
            print("SMOKE FAILED: socket did not connect")
            socket.disconnect()
            return 1
        }

        for step in 0..<20 {
            socket.sendDrawPoint(x: 50 + step * 3, y: 40, color: "#FF0000")
            try? await Task.sleep(nanoseconds: 20_000_000)
        }
        print("SMOKE: sent 20 draw points")
        try? await Task.sleep(nanoseconds: 500_000_000)
        socket.disconnect()

        print("SMOKE OK")
        return 0
    }

    private static func baseURLFromArguments() -> URL {
        for argument in CommandLine.arguments.dropFirst() {
            if argument.hasPrefix("--smoke-base-url=") {
                let value = String(argument.dropFirst("--smoke-base-url=".count))
                if let url = UschiClient.sanitizedBaseURL(value) {
                    return url
                }
            }
        }
        return SettingsStore.storedBaseURL ?? SettingsStore.fallbackURL
    }

    private static func waitForSocket(_ socket: DrawSocket, timeout: TimeInterval) async -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if socket.status == .connected { return true }
            try? await Task.sleep(nanoseconds: 100_000_000)
        }
        return false
    }
}
