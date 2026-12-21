import SwiftUI

/// The menu bar window (#89, `.menuBarExtraStyle(.window)`), in the
/// look of the web frontend: header with the LED logo, the Uschi
/// wordmark and the red "Aus"; a search field that grabs focus on open;
/// the modules as blue buttons in the web's groups (the last switched
/// one ringed); video with link field, last links and the Nextcloud
/// previews; settings, version line and quit at the bottom.
struct MenuBarContentView: View {
    @ObservedObject var model: MenuBarModel
    @ObservedObject var settings: SettingsStore
    @ObservedObject var autostart: AutostartController
    @ObservedObject var video: VideoModel
    @ObservedObject var commute: CommuteModel
    @ObservedObject var voice: VoiceModel
    @FocusState private var searchFocused: Bool
    /// The scroll area's height, dragged at the grip and kept across launches.
    @AppStorage("menuBarScrollHeight") private var scrollHeight: Double = 300
    /// The height when the current drag began.
    @State private var dragStartHeight: Double?
    @State private var showSettings = false

    private let moduleColumns = Array(repeating: GridItem(.flexible(), spacing: 6), count: 3)
    private let videoColumns = Array(repeating: GridItem(.flexible(), spacing: 8), count: 3)

    var body: some View {
        VStack(spacing: 0) {
            header
                .padding(.horizontal, 14)
                .padding(.top, 12)
                .padding(.bottom, 10)

            voiceRow
                .padding(.horizontal, 14)
                .padding(.bottom, 10)

            searchField
                .padding(.horizontal, 14)
                .padding(.bottom, 10)

            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if isSearching {
                        searchResults
                    } else {
                        modules
                        commuteSection
                        videoSection
                    }
                }
                .padding(.horizontal, 14)
                .padding(.bottom, 12)
            }
            // a ScrollView in a menu bar window asks for almost no height,
            // and a MenuBarExtra window cannot be resized: the grip below
            // sets the height, the last one is remembered (UserDefaults)
            .frame(height: scrollHeight)

            resizeGrip

            footer
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
        }
        .frame(width: 400)
        .background(.black.opacity(0.35))
        .preferredColorScheme(.dark)
        .onAppear {
            // fresh search for every opening, first keystroke lands here
            model.searchText = ""
            searchFocused = true
        }
    }

    // MARK: header

    private var header: some View {
        HStack(spacing: 10) {
            UschiWordmark(logoSize: 28, font: .title2, listening: voice.listening)
            Spacer()
            ModuleButton(entry: offEntry, destructive: true, active: model.isActive(offEntry)) {
                Task { await model.select(offEntry.route) }
            }
            .frame(width: 74)
            .help("Alle Module ausschalten")
        }
    }

    /// Push-to-talk with the Mac's microphone; next to it the switch for
    /// Uschi's own ears on the Pi.
    private var voiceRow: some View {
        VStack(spacing: 8) {
            HStack(spacing: 8) {
                PushToTalkButton(model: voice, minHeight: 30, cornerRadius: 8)
                if voice.hasEars {
                    Button {
                        Task { await voice.setMuted(!voice.muted) }
                    } label: {
                        Image(systemName: voice.muted ? "ear.trianglebadge.exclamationmark" : "ear")
                            .frame(width: 22, height: 22)
                    }
                    .help(voice.muted ? "Uschi wieder zuhören lassen" : "Uschi soll nicht zuhören")
                    .accessibilityLabel(voice.muted ? "Wieder zuhören" : "Nicht zuhören")
                }
            }
            if !VoiceAnswerView.isEmpty(voice) {
                VoiceAnswerView(model: voice)
            }
        }
    }

    private var searchField: some View {
        HStack(spacing: 6) {
            Image(systemName: "magnifyingglass")
                .foregroundStyle(.secondary)
            TextField("Modul suchen…", text: $model.searchText)
                .textFieldStyle(.plain)
                .autocorrectionDisabled()
                .focused($searchFocused)
                .onSubmit { Task { await startFirstHit() } }
            if !model.searchText.isEmpty {
                Button {
                    model.searchText = ""
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .foregroundStyle(.secondary)
                }
                .buttonStyle(.plain)
                .help("Suche leeren")
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 7)
        .background(.white.opacity(0.07), in: .rect(cornerRadius: 8))
        .overlay {
            RoundedRectangle(cornerRadius: 8)
                .strokeBorder(searchFocused ? UschiBrand.blue5.opacity(0.8) : .white.opacity(0.1), lineWidth: 1)
        }
    }

    // MARK: modules

    @ViewBuilder
    private var modules: some View {
        let groups = model.filteredGroups
        if groups.isEmpty {
            Text("Keine Treffer")
                .font(.callout)
                .foregroundStyle(.secondary)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 12)
        } else {
            ForEach(groups) { group in
                VStack(alignment: .leading, spacing: 6) {
                    GroupDivider(title: group.title)
                    LazyVGrid(columns: moduleColumns, spacing: 6) {
                        ForEach(group.entries) { entry in
                            ModuleButton(entry: entry, active: model.isActive(entry)) {
                                Task { await model.select(entry.route) }
                            }
                        }
                    }
                }
            }
        }
        if let error = model.errorText {
            errorLine(error)
        }
    }

    // MARK: search

    private var isSearching: Bool {
        !model.searchText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    /// While searching: the matching modules, then the matching videos
    /// (Nextcloud names and last played links), "Keine Treffer" if none.
    @ViewBuilder
    private var searchResults: some View {
        let groups = model.filteredGroups
        let cloud = video.cloudMatches(model.searchText)
        let recent = video.recentMatches(model.searchText)
        if groups.isEmpty && cloud.isEmpty && recent.isEmpty {
            Text("Keine Treffer")
                .font(.callout)
                .foregroundStyle(.secondary)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 12)
        }
        if !groups.isEmpty {
            modules
        }
        if !cloud.isEmpty || !recent.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                GroupDivider(title: "Video")
                if !cloud.isEmpty {
                    cloudGrid(cloud)
                }
                ForEach(recent, id: \.self) { link in
                    Button {
                        Task { await video.play(link) }
                    } label: {
                        Label(link, systemImage: "clock.arrow.circlepath")
                            .lineLimit(1)
                            .truncationMode(.middle)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .buttonStyle(.borderless)
                    .disabled(video.busy)
                }
                if let error = video.errorText {
                    errorLine(error)
                }
            }
        }
    }

    /// Return starts the first module hit, else plays the first video hit.
    private func startFirstHit() async {
        if !model.filteredGroups.isEmpty {
            await model.startFirstMatch()
        } else if let first = video.cloudMatches(model.searchText).first {
            await video.play(first)
        } else if let link = video.recentMatches(model.searchText).first {
            await video.play(link)
        }
    }

    private func cloudGrid(_ items: [NextcloudVideo]) -> some View {
        LazyVGrid(columns: videoColumns, spacing: 8) {
            ForEach(items) { item in
                NextcloudVideoTile(
                    video: item,
                    previewURL: video.client.nextcloudPreviewURL(item),
                    disabled: video.busy
                ) {
                    Task { await video.play(item) }
                }
            }
        }
    }

    // MARK: commute

    /// #110: search a destination, Uschi shows the ride from home at once
    /// (it stays until something else is chosen); the family members'
    /// views as buttons. Destinations per person are set in web and iOS.
    private var commuteSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            GroupDivider(title: "Weg")
            HStack(spacing: 6) {
                TextField("Wohin? Haltestelle, Adresse, Ort", text: $commute.query)
                    .textFieldStyle(.roundedBorder)
                    .autocorrectionDisabled()
                    .onSubmit {
                        if let first = commute.results.first { Task { await commute.go(first) } }
                    }
                if commute.searching || commute.busy {
                    ProgressView().controlSize(.small)
                }
                if !commute.recent.isEmpty {
                    Menu {
                        ForEach(commute.recent, id: \.identity) { target in
                            Button(target.shortName) { Task { await commute.go(target) } }
                        }
                    } label: {
                        Image(systemName: "clock.arrow.circlepath")
                    }
                    .menuIndicator(.hidden)
                    .fixedSize()
                    .help("Zuletzt")
                }
            }
            ForEach(commute.results, id: \.identity) { target in
                Button {
                    Task { await commute.go(target) }
                } label: {
                    Label(target.shortName, systemImage: target.icon)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .buttonStyle(.borderless)
                .disabled(commute.busy)
            }
            let withTarget = commute.persons.filter { commute.person($0) != nil }
            if !withTarget.isEmpty {
                LazyVGrid(columns: moduleColumns, spacing: 6) {
                    ForEach(withTarget, id: \.self) { name in
                        Button(name) { Task { await commute.show(name) } }
                            .help("Weg von \(name): \(commute.person(name)?.target.shortName ?? "")")
                    }
                }
            }
            if let error = commute.errorText {
                errorLine(error)
            }
        }
    }

    // MARK: video

    private var videoSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            GroupDivider(title: "Video")
            HStack(spacing: 6) {
                TextField("Video-Link (MP4, WebM, HLS, GIF)", text: $video.link)
                    .textFieldStyle(.roundedBorder)
                    .autocorrectionDisabled()
                    .onSubmit { Task { await video.playLink() } }
                Button {
                    Task { await video.playLink() }
                } label: {
                    Image(systemName: "play.fill")
                }
                .buttonStyle(.borderedProminent)
                .disabled(!video.canPlayLink)
                .help("Abspielen")
                Button {
                    Task { await video.stop() }
                } label: {
                    Image(systemName: "stop.fill")
                }
                .help("Video stoppen")
                if !video.recent.isEmpty {
                    Menu {
                        ForEach(video.recent, id: \.self) { link in
                            Button(link) { Task { await video.play(link) } }
                        }
                    } label: {
                        Image(systemName: "clock.arrow.circlepath")
                    }
                    .menuIndicator(.hidden)
                    .fixedSize()
                    .help("Zuletzt gespielt")
                }
            }
            if let error = video.errorText {
                errorLine(error)
            }
            if !video.cloud.isEmpty {
                Text("Nextcloud")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .padding(.top, 2)
                cloudGrid(video.cloud)
            }
        }
    }

    // MARK: resize

    static let scrollHeightRange: ClosedRange<Double> = 120...900

    /// A divider with a handle: drag it up or down to change the window height.
    private var resizeGrip: some View {
        ZStack {
            Divider()
            Capsule()
                .fill(.white.opacity(0.25))
                .frame(width: 36, height: 4)
        }
        .frame(height: 10)
        .contentShape(Rectangle())
        .onHover { inside in
            if inside { NSCursor.resizeUpDown.push() } else { NSCursor.pop() }
        }
        .gesture(
            DragGesture(minimumDistance: 1, coordinateSpace: .global)
                .onChanged { drag in
                    let start = dragStartHeight ?? scrollHeight
                    dragStartHeight = start
                    let wanted = start + drag.translation.height
                    scrollHeight = min(max(wanted, Self.scrollHeightRange.lowerBound), Self.scrollHeightRange.upperBound)
                }
                .onEnded { _ in dragStartHeight = nil }
        )
        .help("Ziehen, um die Höhe zu ändern")
        .accessibilityLabel("Höhe ändern")
    }

    // MARK: footer

    private var footer: some View {
        VStack(alignment: .leading, spacing: 8) {
            if showSettings {
                TextField("http://klaus.local:3000", text: $settings.baseURLString)
                    .textFieldStyle(.roundedBorder)
                    .autocorrectionDisabled()
                Toggle("Beim Anmelden starten", isOn: autostart.isOnBinding)
                    .toggleStyle(.switch)
                    .controlSize(.small)
                if let error = autostart.errorText {
                    errorLine(error)
                }
                if voice.hasWakeword {
                    SensitivitySlider(model: voice)
                        .help("Wie leicht Uschi auf „Hey Uschi“ aufwacht")
                }
            }
            HStack(spacing: 10) {
                Text(model.versionLine)
                    .font(.caption.monospacedDigit())
                    // gentle orange only on a real mismatch of both versions
                    .foregroundStyle(model.isOutOfSync ? .orange : .secondary)
                Spacer()
                Button {
                    withAnimation(.easeOut(duration: 0.15)) { showSettings.toggle() }
                } label: {
                    Image(systemName: showSettings ? "gearshape.fill" : "gearshape")
                }
                .buttonStyle(.borderless)
                .help("Einstellungen")
                Button {
                    NSApplication.shared.terminate(nil)
                } label: {
                    Image(systemName: "power.circle")
                }
                .buttonStyle(.borderless)
                .keyboardShortcut("q")
                .help("Uschi beenden")
            }
        }
    }

    private func errorLine(_ text: String) -> some View {
        Label(text, systemImage: "exclamationmark.triangle.fill")
            .font(.caption)
            .foregroundStyle(.red)
            .lineLimit(2)
    }
}
