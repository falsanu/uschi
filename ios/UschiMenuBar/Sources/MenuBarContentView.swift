import SwiftUI

/// The menu bar menu (v1 scope, issue #49): the services plus "off"
/// as entries with a checkmark on the locally-tracked active service,
/// Base URL, "Beim Anmelden starten", the version line with both IDs
/// (App-ID from the bundle, UschiID from GET /api/status) and Quit.
/// Text, drawing and tasks are later phases.
struct MenuBarContentView: View {
    @ObservedObject var model: MenuBarModel
    @ObservedObject var settings: SettingsStore
    @ObservedObject var autostart: AutostartController

    var body: some View {
        Picker("Modul", selection: model.serviceSelection) {
            ForEach(model.allEntries) { entry in
                // same SF Symbol as the iOS app's module tile; a native
                // menu shows checkmark and image in one slot, so the
                // active entry carries the checkmark instead of its icon
                Label(entry.label, systemImage: entry.icon).tag(entry.route as String?)
            }
        }
        .pickerStyle(.inline)

        Divider()

        TextField("http://klaus.local:3000", text: $settings.baseURLString)
            .textFieldStyle(.roundedBorder)
            .autocorrectionDisabled()
            .frame(width: 260)

        Toggle("Beim Anmelden starten", isOn: autostart.isOnBinding)

        if let error = model.errorText {
            Text(error)
                .foregroundStyle(.red)
                .lineLimit(2)
                .frame(maxWidth: 260)
        }

        Text(model.versionLine)
            .font(.caption)
            // gentle warning tint (the design's orange) only on a real
            // mismatch of both known versions, neutral otherwise
            .foregroundStyle(model.isOutOfSync ? .orange : .secondary)

        Divider()

        Button("Uschi beenden") {
            NSApplication.shared.terminate(nil)
        }
    }
}
