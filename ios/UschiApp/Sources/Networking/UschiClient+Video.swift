import Foundation

/// Video links and Nextcloud videos (#75): the webserver checks a link,
/// plays it once and returns to the previous module; the Nextcloud list,
/// previews and streams are proxied by the Pi (the app never sees the
/// Nextcloud password).
struct NextcloudVideo: Decodable, Identifiable, Equatable {
    let name: String
    let fileId: String
    var id: String { fileId }
}

struct RecentVideosResponse: Decodable {
    let recent: [String]
}

struct NextcloudVideosResponse: Decodable {
    let configured: Bool?
    let videos: [NextcloudVideo]
}

/// The webserver's `{ "error": "…" }` body, shown as is (German text).
private struct ErrorBody: Decodable {
    let error: String
}

extension UschiClient {
    private func apiURL(_ segments: String...) -> URL {
        segments.reduce(baseURL.appendingPathComponent("api")) { $0.appendingPathComponent($1) }
    }

    /// Turns an HTTP error with a JSON `error` into its readable message.
    private func readable(_ error: Error) -> Error {
        if case APIError.httpStatus(_, let body) = error,
           let data = body.data(using: .utf8),
           let message = try? JSONDecoder().decode(ErrorBody.self, from: data).error {
            return VideoError(message: message)
        }
        return error
    }

    func playVideoRequest(url: String) throws -> URLRequest {
        var request = URLRequest(url: apiURL("video"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(["url": url])
        return request
    }

    func playNextcloudRequest(name: String) throws -> URLRequest {
        var request = URLRequest(url: apiURL("nextcloud", "play"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(["name": name])
        return request
    }

    func fetchRecentVideos() async throws -> [String] {
        let (payload, _) = try await data(for: URLRequest(url: apiURL("video")))
        return try JSONDecoder().decode(RecentVideosResponse.self, from: payload).recent
    }

    /// Plays a link; returns the updated recent list.
    func playVideo(url: String) async throws -> [String] {
        do {
            let (payload, _) = try await data(for: try playVideoRequest(url: url))
            return (try? JSONDecoder().decode(RecentVideosResponse.self, from: payload).recent) ?? []
        } catch {
            throw readable(error)
        }
    }

    func stopVideo() async throws {
        var request = URLRequest(url: apiURL("video", "stop"))
        request.httpMethod = "POST"
        _ = try await data(for: request)
    }

    func fetchNextcloudVideos() async throws -> [NextcloudVideo] {
        do {
            let (payload, _) = try await data(for: URLRequest(url: apiURL("nextcloud", "videos")))
            return try JSONDecoder().decode(NextcloudVideosResponse.self, from: payload).videos
        } catch {
            throw readable(error)
        }
    }

    func playNextcloud(name: String) async throws {
        do {
            _ = try await data(for: try playNextcloudRequest(name: name))
        } catch {
            throw readable(error)
        }
    }

    func nextcloudPreviewURL(_ video: NextcloudVideo) -> URL {
        apiURL("nextcloud", "preview", video.fileId)
    }
}

struct VideoError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}
