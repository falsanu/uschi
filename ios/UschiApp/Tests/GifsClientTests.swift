import Testing
import Foundation
// shared tests compile into both app modules (issue #49)
#if os(iOS)
@testable import UschiApp
#else
@testable import UschiMenuBar
#endif

/// The GIF search posts the term like the web's GIF page does.
@Test func gifSearchPostsTheQueryToPixelgifs() throws {
    let client = UschiClient(baseURL: URL(string: "http://klaus.local:3000")!)
    let request = try client.searchGifsRequest(query: "pixel art")
    #expect(request.url?.absoluteString == "http://klaus.local:3000/pixelgifs/query")
    #expect(request.httpMethod == "POST")
    #expect(request.value(forHTTPHeaderField: "Content-Type") == "application/json")
    let body = try JSONSerialization.jsonObject(with: request.httpBody ?? Data()) as? [String: String]
    #expect(body == ["query": "pixel art"])
}
