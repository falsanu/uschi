import SwiftUI

/// The menu bar menu (v1 scope, issue #49): the search field on top
/// (focus on open, filters the entries live by label), then the
/// services plus "off" as entries with a checkmark on the
/// locally-tracked active service,
/// Base URL, "Beim Anmelden starten", the version line with both IDs
/// (App-ID from the bundle, UschiID from GET /api/status) and Quit.
/// Text, drawing and tasks are later phases.
struct MenuBarContentView: View {
    @ObservedObject var model: MenuBarModel
    @ObservedObject var settings: SettingsStore
    @ObservedObject var autostart: AutostartController
    @ObservedObject var video: VideoModel
    @FocusState private var searchFocused: Bool

    var body: some View {
        // typing filters the entries: the field grabs focus the moment
        // the menu opens, so the first keystroke lands here
        TextField("Modul suchen…", text: $model.searchText)
            .textFieldStyle(.roundedBorder)
            .autocorrectionDisabled()
            .frame(width: 260)
            .focused($searchFocused)
            .onAppear {
                // fresh search for every menu opening
                model.searchText = ""
                searchFocused = true
            }

        if model.filteredEntries.isEmpty {
            Text("Keine Treffer")
                .font(.caption)
                .foregroundStyle(.secondary)
        } else {
            Picker("Modul", selection: model.serviceSelection) {
                ForEach(model.filteredEntries) { entry in
                    // same SF Symbol as the iOS app's module tile; a native
                    // menu shows checkmark and image in one slot, so the
                    // active entry carries the checkmark instead of its icon
                    Label(entry.label, systemImage: entry.icon).tag(entry.route as String?)
                }
            }
            .pickerStyle(.inline)
        }

        Divider()

        // video (#75): link field, last links, Nextcloud folder, stop
        TextField("Video-Link (MP4, WebM, HLS, GIF)", text: $video.link)
            .textFieldStyle(.roundedBorder)
            .autocorrectionDisabled()
            .frame(width: 260)
            .onSubmit { Task { await video.playLink() } }
        HStack {
            Button("Abspielen") { Task { await video.playLink() } }
                .disabled(!video.canPlayLink)
            Button("Video stoppen") { Task { await video.stop() } }
        }
        if let error = video.errorText {
            Text(error)
                .foregroundStyle(.red)
                .lineLimit(2)
                .frame(maxWidth: 260)
        }
        if !video.recent.isEmpty {
            Menu("Zuletzt gespielt") {
                ForEach(video.recent, id: \.self) { link in
                    Button(link) { Task { await video.play(link) } }
                }
            }
        }
        if !video.cloud.isEmpty {
            Menu("Nextcloud") {
                ForEach(video.cloud) { item in
                    Button(item.name) { Task { await video.play(item) } }
                }
            }
        }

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
