import Foundation

/// Commute (#110): destinations per family member and on demand. The
/// webserver proxies the BVG location search, so targets come back
/// ready to store; home is always the start (COMMUTE_FROM on the Pi).
struct CommuteTarget: Codable, Hashable {
    let type: String // "stop", "address" or "poi"
    let id: String?
    let name: String
    let latitude: Double?
    let longitude: Double?

    var identity: String { "\(type)-\(id ?? "")-\(name)" }

    /// „U Spittelmarkt (Berlin)“ -> „U Spittelmarkt“
    var shortName: String { name.replacingOccurrences(of: " (Berlin)", with: "") }

    var icon: String { type == "stop" ? "tram" : "mappin.and.ellipse" }
}

struct CommutePerson: Codable, Hashable {
    let target: CommuteTarget
    let school: Bool
}

struct CommuteState: Decodable {
    let persons: [String]
    let people: [String: CommutePerson]
    let onDemand: CommuteTarget?
    let recent: [CommuteTarget]
}

private struct CommuteSearchResponse: Decodable {
    let results: [CommuteTarget]
}

private struct CommutePersonBody: Encodable {
    let target: CommuteTarget?
    let school: Bool

    // a removed destination is sent as an explicit null
    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(target, forKey: .target)
        try container.encode(school, forKey: .school)
    }

    enum CodingKeys: String, CodingKey { case target, school }
}

extension UschiClient {
    func fetchCommute() async throws -> CommuteState {
        do {
            let (payload, _) = try await data(for: URLRequest(url: apiURL("commute")))
            return try JSONDecoder().decode(CommuteState.self, from: payload)
        } catch {
            throw readable(error)
        }
    }

    func searchCommuteTargets(_ query: String) async throws -> [CommuteTarget] {
        var components = URLComponents(url: apiURL("commute", "search"), resolvingAgainstBaseURL: false)!
        components.queryItems = [URLQueryItem(name: "q", value: query)]
        do {
            let (payload, _) = try await data(for: URLRequest(url: components.url!))
            return try JSONDecoder().decode(CommuteSearchResponse.self, from: payload).results
        } catch {
            throw readable(error)
        }
    }

    /// Shows the ride to an on-demand destination at once (it stays until something else is chosen).
    func goCommute(_ target: CommuteTarget) async throws -> CommuteState {
        var request = URLRequest(url: apiURL("commute", "go"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(["target": target])
        do {
            let (payload, _) = try await data(for: request)
            return try JSONDecoder().decode(CommuteState.self, from: payload)
        } catch {
            throw readable(error)
        }
    }

    /// Sets (or with nil removes) a family member's destination.
    func setCommutePerson(_ name: String, target: CommuteTarget?, school: Bool) async throws -> CommuteState {
        var request = URLRequest(url: apiURL("commute", "people", name))
        request.httpMethod = "PUT"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(CommutePersonBody(target: target, school: school))
        do {
            let (payload, _) = try await data(for: request)
            return try JSONDecoder().decode(CommuteState.self, from: payload)
        } catch {
            throw readable(error)
        }
    }
}

/// The route of a family member's view: `commute/<name in lower case>`.
func commuteRoute(for person: String) -> String {
    "commute/\(person.trimmingCharacters(in: .whitespaces).lowercased())"
}
