import Foundation

/// Shared state of the video screen (iOS) and the video section of the
/// menu bar (#75): link field, last played links, Nextcloud folder.
@MainActor
final class VideoModel: ObservableObject {
    @Published var link = ""
    @Published private(set) var recent: [String] = []
    @Published private(set) var cloud: [NextcloudVideo] = []
    /// The last error near the action (invalid link, no video, Pi down).
    @Published private(set) var errorText: String?
    @Published private(set) var busy = false

    let client: UschiClient

    init(client: UschiClient) {
        self.client = client
    }

    var canPlayLink: Bool {
        !link.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !busy
    }

    func load() async {
        recent = (try? await client.fetchRecentVideos()) ?? recent
        do {
            cloud = try await client.fetchNextcloudVideos()
        } catch {
            cloud = []
        }
    }

    func play(_ url: String) async {
        busy = true
        defer { busy = false }
        do {
            let updated = try await client.playVideo(url: url.trimmingCharacters(in: .whitespacesAndNewlines))
            if !updated.isEmpty { recent = updated }
            link = ""
            errorText = nil
        } catch {
            errorText = error.localizedDescription
        }
    }

    func playLink() async {
        await play(link)
    }

    func play(_ video: NextcloudVideo) async {
        busy = true
        defer { busy = false }
        do {
            try await client.playNextcloud(name: video.name)
            errorText = nil
        } catch {
            errorText = error.localizedDescription
        }
    }

    func stop() async {
        do {
            try await client.stopVideo()
            errorText = nil
        } catch {
            errorText = error.localizedDescription
        }
    }
}
