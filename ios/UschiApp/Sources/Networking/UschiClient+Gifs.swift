import Foundation

/// GIF search of the "GIFs" module (pixelgifs, issue #27): the Giphy
/// search term lives on the Pi; posting a term persists it and starts
/// the module (searching means showing), like the web's GIF page.
private struct GifQueryBody: Codable {
    let query: String
}

extension UschiClient {
    func gifQueryURL() -> URL {
        baseURL.appendingPathComponent("pixelgifs").appendingPathComponent("query")
    }

    func searchGifsRequest(query: String) throws -> URLRequest {
        var request = URLRequest(url: gifQueryURL())
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(GifQueryBody(query: query))
        return request
    }

    /// The last searched term (or the Pi's default), nil when unreachable.
    func fetchGifQuery() async -> String? {
        guard let (payload, _) = try? await data(for: URLRequest(url: gifQueryURL())) else { return nil }
        return try? JSONDecoder().decode(GifQueryBody.self, from: payload).query
    }

    /// Saves the term and starts the GIFs module on the matrix.
    func searchGifs(_ query: String) async throws {
        _ = try await data(for: try searchGifsRequest(query: query.trimmingCharacters(in: .whitespacesAndNewlines)))
    }
}
