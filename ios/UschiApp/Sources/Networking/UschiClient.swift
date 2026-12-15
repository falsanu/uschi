import Foundation

enum APIError: LocalizedError {
    case invalidBaseURL
    case badResponse
    case httpStatus(Int, String)

    var errorDescription: String? {
        switch self {
        case .invalidBaseURL:
            return "Die Basis-URL ist ungültig."
        case .badResponse:
            return "Ungültige Serverantwort."
        case .httpStatus(let code, let body):
            return "Serverfehler \(code)\(body.isEmpty ? "" : ": \(body)")"
        }
    }
}

/// REST client for the uschi webserver on the Pi: module switching
/// (GET /startservice/<route>), text messages (POST /message) and the
/// full tasks API. The base URL is mutable: the settings screen
/// retargets the shared instance without restarting the app.
///
/// Request builders are separate internal functions so tests can pin
/// down method, path and JSON body of every call.
final class UschiClient {
    var baseURL: URL
    let session: URLSession

    init(baseURL: URL, configuration: URLSessionConfiguration = .default) {
        self.baseURL = baseURL
        self.session = URLSession(configuration: configuration)
    }

    /// Normalizes what the user typed: trims, prepends http:// when the
    /// scheme is missing, requires http(s) plus a host.
    static func sanitizedBaseURL(_ raw: String) -> URL? {
        var candidate = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if candidate.isEmpty { return nil }
        if candidate.range(of: "://") == nil {
            candidate = "http://" + candidate
        }
        guard let url = URL(string: candidate),
              let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https",
              url.host() != nil
        else { return nil }
        return url
    }

    // MARK: - Request builders

    func startServiceRequest(route: String) throws -> URLRequest {
        var request = URLRequest(url: baseURL
            .appendingPathComponent("startservice")
            .appendingPathComponent(route.lowercased()))
        request.httpMethod = "GET"
        return request
    }

    func messageRequest(_ body: some Encodable) throws -> URLRequest {
        var request = URLRequest(url: baseURL.appendingPathComponent("message"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(body)
        return request
    }

    /// Reads that decide "reachable or not" give up quickly: with klaus
    /// off nobody answers, and the 60 s URLSession default kept the
    /// screens on their spinner instead of the "Ein" button (#48).
    static let reachabilityTimeout: TimeInterval = 6

    func tasksRequest() throws -> URLRequest {
        var request = URLRequest(url: tasksURL())
        request.httpMethod = "GET"
        request.timeoutInterval = Self.reachabilityTimeout
        return request
    }

    func saveChoresRequest(_ chores: [String: ChoreSet]) throws -> URLRequest {
        try jsonRequest(url: tasksURL("chores"), method: "PUT", body: chores)
    }

    func newWeekRequest() throws -> URLRequest {
        try emptyRequest(url: tasksURL("chores/newweek"), method: "POST")
    }

    func saveMonthlyRequest(_ monthly: MonthlyData) throws -> URLRequest {
        try jsonRequest(url: tasksURL("monthly"), method: "PUT", body: monthly)
    }

    func newMonthRequest() throws -> URLRequest {
        try emptyRequest(url: tasksURL("monthly/newmonth"), method: "POST")
    }

    func addTodoRequest(person: String, text: String) throws -> URLRequest {
        try jsonRequest(url: todosURL(person), method: "POST", body: ["text": text])
    }

    func toggleTodoRequest(person: String, id: Int) throws -> URLRequest {
        var request = URLRequest(url: todosURL(person).appendingPathComponent("\(id)"))
        request.httpMethod = "PATCH"
        return request
    }

    func cleanupTodosRequest(person: String) throws -> URLRequest {
        var request = URLRequest(url: todosURL(person, "cleanup"))
        request.httpMethod = "POST"
        return request
    }

    // MARK: - Calls

    /// Starts a service on the Pi ("off" stops everything).
    func startService(_ route: String) async throws {
        _ = try await data(for: try startServiceRequest(route: route))
    }

    /// Sends a text message; returns the `delivered` flag from the
    /// webserver response (false when the draw module's IPC is down).
    @discardableResult
    func sendMessage(_ body: MessageBody) async throws -> Bool {
        let (payload, _) = try await data(for: try messageRequest(body))
        return (try? JSONDecoder().decode(MessageResponse.self, from: payload))?.delivered ?? false
    }

    struct MessageResponse: Decodable {
        let delivered: Bool?
    }

    func clearText() async throws {
        _ = try await data(for: try messageRequest(ClearBody.text))
    }

    func clearDrawing() async throws {
        _ = try await data(for: try messageRequest(ClearBody.drawing))
    }

    func fetchTasks() async throws -> TasksData {
        let (payload, _) = try await data(for: try tasksRequest())
        return try JSONDecoder().decode(TasksData.self, from: payload)
    }

    func saveChores(_ chores: [String: ChoreSet]) async throws {
        _ = try await data(for: try saveChoresRequest(chores))
    }

    func newWeek() async throws {
        _ = try await data(for: try newWeekRequest())
    }

    func saveMonthly(_ monthly: MonthlyData) async throws {
        _ = try await data(for: try saveMonthlyRequest(monthly))
    }

    func newMonth() async throws {
        _ = try await data(for: try newMonthRequest())
    }

    func addTodo(person: String, text: String) async throws {
        _ = try await data(for: try addTodoRequest(person: person, text: text))
    }

    func toggleTodo(person: String, id: Int) async throws {
        _ = try await data(for: try toggleTodoRequest(person: person, id: id))
    }

    func cleanupTodos(person: String) async throws {
        _ = try await data(for: try cleanupTodosRequest(person: person))
    }

    /// Cheap reachability probe for the settings screen.
    func ping() async throws {
        _ = try await data(for: try tasksRequest())
    }

    /// The uschi version from GET /api/status (issue #44). Nil when the
    /// endpoint is missing (older core without #44), misbehaving or the
    /// version field is absent - the settings screen shows "Uschi v—" then.
    func fetchVersion() async -> String? {
        guard let (payload, _) = try? await data(for: try statusRequest()),
              let status = try? JSONDecoder().decode(StatusResponse.self, from: payload),
              let version = status.version?.trimmingCharacters(in: .whitespaces),
              !version.isEmpty
        else { return nil }
        return version
    }

    struct StatusResponse: Decodable {
        let version: String?
    }

    func statusRequest() throws -> URLRequest {
        var request = URLRequest(url: baseURL
            .appendingPathComponent("api")
            .appendingPathComponent("status"))
        request.httpMethod = "GET"
        request.timeoutInterval = Self.reachabilityTimeout
        return request
    }

    /// The custom HUDs from GET /api/huds (issue #58), as catalog entries:
    /// route hud/<id>, label = the HUD's name, the shared HUD symbol.
    /// Throws like every call - the callers guard with nil and simply
    /// show no HUD section.
    func fetchHuds() async throws -> [ServiceEntry] {
        let (payload, _) = try await data(for: try hudsRequest())
        let response = try JSONDecoder().decode(HudsResponse.self, from: payload)
        return response.huds.map {
            ServiceEntry(route: "hud/\($0.id)", label: $0.name, icon: "square.grid.2x2")
        }
    }

    struct HudsResponse: Decodable {
        struct Hud: Decodable {
            let id: String
            let name: String
        }
        let huds: [Hud]
    }

    func hudsRequest() throws -> URLRequest {
        var request = URLRequest(url: baseURL
            .appendingPathComponent("api")
            .appendingPathComponent("huds"))
        request.httpMethod = "GET"
        return request
    }

    // MARK: - Helpers

    func data(for request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let (payload, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw APIError.badResponse }
        guard (200...299).contains(http.statusCode) else {
            throw APIError.httpStatus(http.statusCode, String(data: payload, encoding: .utf8) ?? "")
        }
        return (payload, http)
    }

    private func tasksURL(_ suffix: String? = nil) -> URL {
        var url = baseURL.appendingPathComponent("api").appendingPathComponent("tasks")
        if let suffix {
            for segment in suffix.split(separator: "/") {
                url = url.appendingPathComponent(String(segment))
            }
        }
        return url
    }

    private func todosURL(_ person: String, _ action: String? = nil) -> URL {
        var url = baseURL
            .appendingPathComponent("api")
            .appendingPathComponent("todos")
            .appendingPathComponent(person.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? person)
        if let action {
            url = url.appendingPathComponent(action)
        }
        return url
    }

    private func emptyRequest(url: URL, method: String) throws -> URLRequest {
        var request = URLRequest(url: url)
        request.httpMethod = method
        return request
    }

    private func jsonRequest(url: URL, method: String, body: some Encodable) throws -> URLRequest {
        var request = URLRequest(url: url)
        request.httpMethod = method
        if let bodyData = try? JSONEncoder().encode(body) {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = bodyData
        }
        return request
    }
}
