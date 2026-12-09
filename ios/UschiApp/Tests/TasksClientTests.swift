import Testing
import Foundation
// shared tests compile into both app modules (issue #49)
#if os(iOS)
@testable import UschiApp
#else
@testable import UschiMenuBar
#endif

/// URLProtocol stub so the client tests run without the Pi: every
/// request is recorded and answered from the handler.
final class StubURLProtocol: URLProtocol {
    nonisolated(unsafe) static var handler: ((URLRequest) throws -> (Int, Data))?
    nonisolated(unsafe) static var recordedRequests: [URLRequest] = []

    static func reset(handler: ((URLRequest) throws -> (Int, Data))? = nil) {
        self.handler = handler
        recordedRequests = []
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        Self.recordedRequests.append(request)
        guard let handler = Self.handler else {
            client?.urlProtocol(self, didFailWithError: URLError(.badServerResponse))
            return
        }
        do {
            let (status, data) = try handler(request)
            let response = HTTPURLResponse(
                url: request.url!,
                statusCode: status,
                httpVersion: "HTTP/1.1",
                headerFields: ["Content-Type": "application/json"]
            )!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        } catch {
            client?.urlProtocol(self, didFailWithError: error)
        }
    }
}

/// URLProtocol turns httpBody into a stream; this reads it back.
extension URLRequest {
    var bodyData: Data? {
        if let body = httpBody { return body }
        guard let stream = httpBodyStream else { return nil }
        stream.open()
        defer { stream.close() }
        var data = Data()
        let bufferSize = 4096
        let buffer = UnsafeMutablePointer<UInt8>.allocate(capacity: bufferSize)
        defer { buffer.deallocate() }
        while stream.hasBytesAvailable {
            let read = stream.read(buffer, maxLength: bufferSize)
            if read <= 0 { break }
            data.append(buffer, count: read)
        }
        return data
    }
}

func makeStubbedClient() -> UschiClient {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [StubURLProtocol.self]
    return UschiClient(baseURL: URL(string: "http://klaus.local:3000")!, configuration: configuration)
}

let sampleTasksJSON = """
{
  "persons": ["Helena", "Mathilda", "Karina", "Jan"],
  "kids": ["Mathilda", "Helena"],
  "chores": {"Mathilda": {"required": ["A"],
                          "optional": []}},
  "todos": {"Jan": [{"id": 1, "text": "Test", "done": false}]},
  "monthly": {"bottles": {"person": "Jan", "done": false},
              "disneyPlus": {"Mathilda": true, "Helena": false}}
}
"""

func jsonBody(_ request: URLRequest) throws -> [String: Any] {
    let data = try #require(try request.bodyData)
    return try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
}

/// The tasks API wrapper: every route pinned down against the routes
/// the webserver implements (Uschi/src/commands/webserver/index.ts).
@Test func fetchTasksDecodesTheRoster() async throws {
    StubURLProtocol.reset { _ in (200, Data(sampleTasksJSON.utf8)) }
    let client = makeStubbedClient()
    let tasks = try await client.fetchTasks()
    #expect(tasks.persons == ["Helena", "Mathilda", "Karina", "Jan"])
    #expect(tasks.kids == ["Mathilda", "Helena"])
    #expect(tasks.chores["Mathilda"]?.required == ["A"])
    #expect(tasks.todos["Jan"]?.first?.id == 1)
    #expect(tasks.monthly.bottles.person == "Jan")
    #expect(tasks.monthly.disneyPlus["Mathilda"] == true)
}

@Test func addTodoPostsJsonToPersonRoute() async throws {
    StubURLProtocol.reset { _ in (200, Data(sampleTasksJSON.utf8)) }
    let client = makeStubbedClient()
    try await client.addTodo(person: "Jan", text: "Milch kaufen")
    let request = try #require(StubURLProtocol.recordedRequests.first)
    #expect(request.httpMethod == "POST")
    #expect(request.url?.path == "/api/todos/Jan")
    let body = try jsonBody(request)
    #expect(body["text"] as? String == "Milch kaufen")
}

@Test func addTodoPercentEncodesThePerson() async throws {
    StubURLProtocol.reset { _ in (200, Data(sampleTasksJSON.utf8)) }
    let client = makeStubbedClient()
    try await client.addTodo(person: "Hélène", text: "x")
    let request = try #require(StubURLProtocol.recordedRequests.first)
    #expect(request.url?.path == "/api/todos/H%C3%A9l%C3%A8ne")
}

@Test func toggleTodoPatchesTheTodoRoute() async throws {
    StubURLProtocol.reset { _ in (200, Data(sampleTasksJSON.utf8)) }
    let client = makeStubbedClient()
    try await client.toggleTodo(person: "Jan", id: 3)
    let request = try #require(StubURLProtocol.recordedRequests.first)
    #expect(request.httpMethod == "PATCH")
    #expect(request.url?.path == "/api/todos/Jan/3")
}

@Test func cleanupTodosPostsCleanupRoute() async throws {
    StubURLProtocol.reset { _ in (200, Data(sampleTasksJSON.utf8)) }
    let client = makeStubbedClient()
    try await client.cleanupTodos(person: "Jan")
    let request = try #require(StubURLProtocol.recordedRequests.first)
    #expect(request.httpMethod == "POST")
    #expect(request.url?.path == "/api/todos/Jan/cleanup")
}

@Test func saveChoresPutsTheFullForm() async throws {
    StubURLProtocol.reset { _ in (200, Data(sampleTasksJSON.utf8)) }
    let client = makeStubbedClient()
    let chores = ["Mathilda": ChoreSet(required: ["A", "B"], optional: ["C"])]
    try await client.saveChores(chores)
    let request = try #require(StubURLProtocol.recordedRequests.first)
    #expect(request.httpMethod == "PUT")
    #expect(request.url?.path == "/api/tasks/chores")
    let body = try jsonBody(request)
    let mathilda = try #require(body["Mathilda"] as? [String: [String]])
    #expect(mathilda["required"] == ["A", "B"])
    #expect(mathilda["optional"] == ["C"])
}

@Test func newWeekPostsNewWeekRoute() async throws {
    StubURLProtocol.reset { _ in (200, Data(sampleTasksJSON.utf8)) }
    let client = makeStubbedClient()
    try await client.newWeek()
    let request = try #require(StubURLProtocol.recordedRequests.first)
    #expect(request.httpMethod == "POST")
    #expect(request.url?.path == "/api/tasks/chores/newweek")
}

@Test func saveMonthlyPutsTheMonthlyBlock() async throws {
    StubURLProtocol.reset { _ in (200, Data(sampleTasksJSON.utf8)) }
    let client = makeStubbedClient()
    let monthly = MonthlyData(
        bottles: BottleDuty(person: "Jan", done: true),
        disneyPlus: ["Mathilda": true]
    )
    try await client.saveMonthly(monthly)
    let request = try #require(StubURLProtocol.recordedRequests.first)
    #expect(request.httpMethod == "PUT")
    #expect(request.url?.path == "/api/tasks/monthly")
    let body = try jsonBody(request)
    let bottles = try #require(body["bottles"] as? [String: Any])
    #expect(bottles["person"] as? String == "Jan")
    #expect(bottles["done"] as? Bool == true)
    let disney = try #require(body["disneyPlus"] as? [String: Bool])
    #expect(disney["Mathilda"] == true)
}

@Test func newMonthPostsNewMonthRoute() async throws {
    StubURLProtocol.reset { _ in (200, Data(sampleTasksJSON.utf8)) }
    let client = makeStubbedClient()
    try await client.newMonth()
    let request = try #require(StubURLProtocol.recordedRequests.first)
    #expect(request.httpMethod == "POST")
    #expect(request.url?.path == "/api/tasks/monthly/newmonth")
}

@Test func httpErrorsSurfaceAsAPIError() async throws {
    StubURLProtocol.reset { _ in (404, Data(#"{"error": "unknown person: X"}"#.utf8)) }
    let client = makeStubbedClient()
    await #expect(throws: APIError.self) {
        try await client.addTodo(person: "Jan", text: "x")
    }
}

@Test func startServiceHitsLowercaseRoute() throws {
    let client = UschiClient(baseURL: URL(string: "http://klaus.local:3000")!)
    let request = try client.startServiceRequest(route: "KidsNews")
    #expect(request.httpMethod == "GET")
    #expect(request.url?.absoluteString == "http://klaus.local:3000/startservice/kidsnews")
}

/// GET /api/status (issue #44): the version shows when the endpoint
/// answers, "Uschi v—" when it is missing (older core) or errors.
@Test func fetchVersionDecodesTheStatusEndpoint() async throws {
    StubURLProtocol.reset { _ in (200, Data(#"{"version": "2026.12.0"}"#.utf8)) }
    let client = makeStubbedClient()
    let version = await client.fetchVersion()
    #expect(version == "2026.12.0")
    let request = try #require(StubURLProtocol.recordedRequests.first)
    #expect(request.httpMethod == "GET")
    #expect(request.url?.path == "/api/status")
}

@Test func fetchVersionReturnsNilOnMissingEndpoint() async {
    StubURLProtocol.reset { _ in (404, Data(#"{"error": "not found"}"#.utf8)) }
    let client = makeStubbedClient()
    let version = await client.fetchVersion()
    #expect(version == nil)
}

@Test func fetchVersionReturnsNilWithoutVersionField() async {
    StubURLProtocol.reset { _ in (200, Data("{}".utf8)) }
    let client = makeStubbedClient()
    let version = await client.fetchVersion()
    #expect(version == nil)
}

@Test func sanitizedBaseURLPrependsHttpScheme() throws {
    #expect(UschiClient.sanitizedBaseURL("klaus.local:3000")?.absoluteString == "http://klaus.local:3000")
    #expect(UschiClient.sanitizedBaseURL(" http://klaus.local:3000 ")?.absoluteString == "http://klaus.local:3000")
    #expect(UschiClient.sanitizedBaseURL("https://uschi.example.com:3000") != nil)
    #expect(UschiClient.sanitizedBaseURL("ftp://klaus.local") == nil)
    #expect(UschiClient.sanitizedBaseURL("   ") == nil)
}

// The custom HUDs (issue #58): GET /api/huds, decoded as catalog
// entries (route hud/<id>, label = the HUD's name).

@Test func hudsRequestHitsTheApiPath() throws {
    let client = UschiClient(baseURL: URL(string: "http://klaus.local:3000")!)
    let request = try client.hudsRequest()
    #expect(request.httpMethod == "GET")
    #expect(request.url?.absoluteString == "http://klaus.local:3000/api/huds")
}

@Test func fetchHudsDecodesCustomHudRoutes() async throws {
    let payload = """
    {"startup": "hud/wochenende", "huds": [
      {"id": "wochenende", "name": "Wochenende", "modules": [{"module": "school", "seconds": 10}]},
      {"id": "still", "name": "Still"}
    ]}
    """
    StubURLProtocol.reset { _ in (200, Data(payload.utf8)) }
    let client = makeStubbedClient()
    let huds = try await client.fetchHuds()
    #expect(huds.map(\.route) == ["hud/wochenende", "hud/still"])
    #expect(huds.map(\.label) == ["Wochenende", "Still"])
    #expect(huds.allSatisfy { $0.icon == "square.grid.2x2" })
    #expect(StubURLProtocol.recordedRequests.first?.url?.path == "/api/huds")
}

@Test func fetchHudsOverAnErrorThrowsForTheCallerToGuard() async {
    StubURLProtocol.reset { _ in (500, Data("{}".utf8)) }
    let client = makeStubbedClient()
    do {
        _ = try await client.fetchHuds()
        Issue.record("expected a throw on a 500")
    } catch {
        // the views guard with nil/[]: no HUD section, no crash
    }
}
