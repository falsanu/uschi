import SwiftUI

/// Video screen (#75): paste an http(s) video link, or pick a video from
/// the Nextcloud folder; Uschi plays it once and returns to the module
/// that ran before. Grouped list like the Todos screen.
struct VideoScreenView: View {
    @ObservedObject var model: VideoModel

    var body: some View {
        NavigationStack {
            List {
                linkSection
                if !model.recent.isEmpty { recentSection }
                if !model.cloud.isEmpty { cloudSection }
            }
            .navigationTitle("Video")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        Task { await model.stop() }
                    } label: {
                        Label("Video stoppen", systemImage: "stop.fill")
                    }
                    .help("Video stoppen")
                }
            }
            .task { await model.load() }
            .refreshable { await model.load() }
        }
    }

    private var linkSection: some View {
        Section {
            TextField("https://…/video.mp4", text: $model.link)
                .keyboardType(.URL)
                .textContentType(.URL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.go)
                .onSubmit { Task { await model.playLink() } }
            Button {
                Task { await model.playLink() }
            } label: {
                HStack {
                    Label("Abspielen", systemImage: "play.fill")
                    if model.busy {
                        Spacer()
                        ProgressView()
                    }
                }
            }
            .disabled(!model.canPlayLink)
            if let error = model.errorText {
                Label(error, systemImage: "exclamationmark.triangle")
                    .foregroundStyle(.red)
            }
        } header: {
            Text("Video-Link")
        } footer: {
            Text("MP4, WebM, HLS oder GIF aus dem Netz. Kein YouTube. Danach zeigt Uschi wieder das vorherige Modul.")
        }
    }

    private var recentSection: some View {
        Section("Zuletzt gespielt") {
            ForEach(model.recent, id: \.self) { link in
                Button {
                    Task { await model.play(link) }
                } label: {
                    Label(link, systemImage: "clock.arrow.circlepath")
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
                .disabled(model.busy)
            }
        }
    }

    private var cloudSection: some View {
        Section("Nextcloud") {
            ForEach(model.cloud) { video in
                Button {
                    Task { await model.play(video) }
                } label: {
                    HStack(spacing: 12) {
                        AsyncImage(url: model.client.nextcloudPreviewURL(video)) { image in
                            image.resizable().scaledToFill()
                        } placeholder: {
                            Image(systemName: "film").foregroundStyle(.secondary)
                        }
                        .frame(width: 72, height: 48)
                        .clipShape(.rect(cornerRadius: 6))
                        .accessibilityHidden(true)
                        Text(video.name)
                            .foregroundStyle(.primary)
                            .lineLimit(2)
                    }
                }
                .disabled(model.busy)
                .accessibilityLabel("\(video.name) abspielen")
            }
        }
    }
}
