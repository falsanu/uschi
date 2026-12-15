import SwiftUI

/// Settings screen: the base URL of the uschi webserver (UserDefaults,
/// default http://klaus.local:3000) plus a tested connection status
/// and the uschi version from GET /api/status.
struct SettingsScreenView: View {
    @EnvironmentObject private var settings: SettingsStore
    @Environment(\.uschiClient) private var client

    enum TestState: Equatable {
        case idle
        case running
        case ok(millis: Int)
        case failed(String)
    }

    @State private var testState: TestState = .idle
    @State private var showProgress = false
    @State private var uschiVersion: String?
    /// The app's own marketing version (App-ID); constant for the run
    @State private var appVersion = VersionInfo.appVersion() ?? "—"

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("http://klaus.local:3000", text: $settings.baseURLString)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .onSubmit(normalize)
                } header: {
                    Text("Server")
                } footer: {
                    Text("Basis-URL des Uschi-Webservers auf dem Raspberry Pi. Wird beim Tippen gespeichert.")
                }

                Section {
                    Button {
                        testConnection()
                    } label: {
                        HStack {
                            Text("Verbindung testen")
                                .font(.subheadline.weight(.semibold))
                            Spacer()
                            if showProgress {
                                ProgressView()
                            }
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(isRunning)

                    statusRow

                    // #48: unreachable - offer to power the Pi on
                    if case .failed = testState {
                        PowerOnControls { testConnection() }
                            .frame(maxWidth: .infinity)
                    }
                } header: {
                    Text("Verbindungsstatus")
                }

                Section {
                    // both IDs side by side (ADR-0004 bumps them in
                    // lockstep): a known mismatch gets the gentle
                    // orange warning tint, the design's warning color
                    LabeledContent("App") {
                        Text("v\(appVersion)")
                            .foregroundStyle(versionsOutOfSync ? Color.orange : .primary)
                    }
                    LabeledContent("Uschi") {
                        Text("v\(uschiVersion ?? "—")")
                            .foregroundStyle(versionsOutOfSync ? Color.orange : .primary)
                    }
                } header: {
                    Text("Über")
                } footer: {
                    Text("iPad und Raspberry Pi müssen sich im selben WLAN befinden; unsicheres http:// ist für das lokale Netzwerk erlaubt (ATS-Ausnahme in Info.plist). Die Uschi-Version liefert GET /api/status (Issue #44); laufen die Versionen auseinander, werden beide orange hervorgehoben.")
                }
            }
            .navigationTitle("Einstellungen")
            .task { uschiVersion = await client.fetchVersion() }
        }
    }

    @ViewBuilder
    private var statusRow: some View {
        switch testState {
        case .idle:
            StatusLine(text: "Noch nicht getestet")
        case .running:
            StatusLine(text: "Teste Verbindung…", color: .orange)
        case .ok(let millis):
            // monospaced digits: the value changes between runs
            StatusLine(text: "Erreichbar (\(millis) ms)", color: .green)
                .monospacedDigit()
        case .failed(let message):
            StatusLine(text: message, color: .red)
        }
    }

    private var isRunning: Bool {
        if case .running = testState { return true }
        return false
    }

    /// Gentle highlight only on a real mismatch of both known versions
    private var versionsOutOfSync: Bool {
        VersionInfo.isOutOfSync(app: appVersion, server: uschiVersion)
    }

    private func normalize() {
        guard let url = UschiClient.sanitizedBaseURL(settings.baseURLString) else { return }
        settings.baseURLString = url.absoluteString
    }

    private func testConnection() {
        guard let base = UschiClient.sanitizedBaseURL(settings.baseURLString) else {
            testState = .failed("Ungültige URL")
            return
        }
        testState = .running
        // spec: delay the progress presentation by 500 ms to avoid a
        // flash during short operations
        showProgress = false
        Task {
            try? await Task.sleep(nanoseconds: 500_000_000)
            if isRunning { showProgress = true }
        }
        let started = Date()
        let probe = UschiClient(baseURL: base)
        Task {
            do {
                try await probe.ping()
                let millis = Int(Date().timeIntervalSince(started) * 1000)
                testState = .ok(millis: millis)
                uschiVersion = await probe.fetchVersion()
            } catch {
                testState = .failed("Nicht erreichbar: \(error.localizedDescription)")
            }
        }
    }
}
