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

    /// Nextcloud videos whose name contains the search text (menu bar
    /// search, case-insensitive); all of them without a search.
    func cloudMatches(_ searchText: String) -> [NextcloudVideo] {
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return cloud }
        return cloud.filter { $0.name.localizedCaseInsensitiveContains(query) }
    }

    /// Last played links containing the search text; all without one.
    func recentMatches(_ searchText: String) -> [String] {
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return recent }
        return recent.filter { $0.localizedCaseInsensitiveContains(query) }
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
