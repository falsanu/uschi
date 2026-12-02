import SwiftUI

/// Settings screen: the base URL of the uschi webserver (UserDefaults,
/// default http://klaus.local:3000) plus a tested connection status.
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
    @State private var uschiVersion: String?

    var body: some View {
        NavigationStack {
            ZStack {
                UschiTheme.background.ignoresSafeArea()
                ScrollView {
                    VStack(spacing: 12) {
                        panel("Server") {
                            VStack(alignment: .leading, spacing: 10) {
                                TextField("http://klaus.local:3000", text: $settings.baseURLString)
                                    .keyboardType(.URL)
                                    .textInputAutocapitalization(.never)
                                    .autocorrectionDisabled()
                                    .textFieldStyle(.roundedBorder)
                                    .onSubmit(normalize)
                                Text("Basis-URL des Uschi-Webservers auf dem Raspberry Pi. Wird beim Tippen gespeichert.")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        }

                        panel("Verbindungsstatus") {
                            VStack(spacing: 12) {
                                Button {
                                    testConnection()
                                } label: {
                                    if case .running = testState {
                                        HStack {
                                            Text("Verbindung testen")
                                            Spacer()
                                            ProgressView()
                                        }
                                    } else {
                                        Text("Verbindung testen")
                                    }
                                }
                                .buttonStyle(AccentButtonStyle())
                                .disabled(isRunning)

                                statusRow
                            }
                        }

                        panel("Über") {
                            HStack(spacing: 8) {
                                Image(systemName: "info.circle")
                                    .foregroundStyle(.secondary)
                                Text("Uschi v\(uschiVersion ?? "—")")
                                Spacer()
                            }
                            .font(.body)
                        }

                        panel("Hinweis") {
                            Text("iPad und Raspberry Pi müssen sich im selben WLAN befinden. Der Pi erreicht die App über die Basis-URL; unsicheres http:// ist für das lokale Netzwerk erlaubt (ATS-Ausnahme in Info.plist).")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                    }
                    .padding(.bottom, 24)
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
            StatusChip(text: "Noch nicht getestet")
        case .running:
            StatusChip(text: "Teste Verbindung…")
        case .ok(let millis):
            StatusChip(text: "Erreichbar (\(millis) ms)", state: .success)
        case .failed(let message):
            StatusChip(text: message, state: .warning)
        }
    }

    private func panel(_ title: String, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            PanelTitle(title)
            content()
        }
        .panel()
        .padding(.horizontal, 14)
    }

    private var isRunning: Bool {
        if case .running = testState { return true }
        return false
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
