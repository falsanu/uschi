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
            Form {
                Section {
                    TextField("http://klaus.local:3000", text: $settings.baseURLString)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .onSubmit(normalize)
                    Button("Normalisieren", action: normalize)
                        .font(.footnote)
                } header: {
                    Text("Server")
                } footer: {
                    Text("Basis-URL des Uschi-Webservers auf dem Raspberry Pi. Wird beim Tippen gespeichert.")
                }

                Section("Verbindungsstatus") {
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
                    .disabled(isRunning)

                    statusRow
                }

                Section("Über") {
                    Label("Uschi v\(uschiVersion ?? "—")", systemImage: "info.circle")
                        .foregroundStyle(.secondary)
                }

                Section {
                    Text("iPad und Raspberry Pi müssen sich im selben WLAN befinden. Der Pi erreicht die App über die Basis-URL; unsicheres http:// ist für das lokale Netzwerk erlaubt (ATS-Ausnahme in Info.plist).")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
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
            Label("Noch nicht getestet", systemImage: "questionmark.circle")
                .foregroundStyle(.secondary)
        case .running:
            Label("Teste Verbindung…", systemImage: "arrow.triangle.2.circlepath")
                .foregroundStyle(.secondary)
        case .ok(let millis):
            Label("Erreichbar (\(millis) ms)", systemImage: "checkmark.circle.fill")
                .foregroundStyle(.green)
        case .failed(let message):
            Label(message, systemImage: "xmark.circle.fill")
                .foregroundStyle(.red)
        }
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
