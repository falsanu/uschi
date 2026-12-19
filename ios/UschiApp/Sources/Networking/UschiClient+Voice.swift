import Foundation

/// GET /api/voice (#2): what Uschi's ears do right now. Everything is
/// optional so an older server never breaks the screens.
struct VoiceStatus: Decodable, Equatable {
    var configured: Bool?
    var captureDevice: String?
    var muted: Bool?
    /// the wake word is active: "Hey Uschi" works right now
    var listening: Bool?
    /// 1 (only loud calls) to 10 (also quiet ones)
    var sensitivity: Int?
    var wakeword: String?
}

/// What Uschi understood and answered.
struct VoiceAnswer: Decodable, Equatable {
    var transcript: String?
    var reply: String?
    var error: String?
}

extension UschiClient {
    func voiceStatusRequest() -> URLRequest {
        var request = URLRequest(url: apiURL("voice"))
        request.timeoutInterval = Self.reachabilityTimeout
        return request
    }

    /// Push-to-talk: the recording as the raw body, like the web does.
    func voiceUploadRequest(wav: Data) -> URLRequest {
        var request = URLRequest(url: apiURL("voice"))
        request.httpMethod = "POST"
        request.setValue("audio/wav", forHTTPHeaderField: "Content-Type")
        request.httpBody = wav
        return request
    }

    func voiceMuteRequest(_ muted: Bool) throws -> URLRequest {
        try voicePost("mute", body: ["muted": muted])
    }

    func voiceSensitivityRequest(_ sensitivity: Int) throws -> URLRequest {
        try voicePost("sensitivity", body: ["sensitivity": sensitivity])
    }

    func fetchVoiceStatus() async throws -> VoiceStatus {
        try await decoded(voiceStatusRequest())
    }

    func sendVoice(wav: Data) async throws -> VoiceAnswer {
        try await decoded(voiceUploadRequest(wav: wav))
    }

    func setVoiceMuted(_ muted: Bool) async throws -> VoiceStatus {
        try await decoded(try voiceMuteRequest(muted))
    }

    func setVoiceSensitivity(_ sensitivity: Int) async throws -> VoiceStatus {
        try await decoded(try voiceSensitivityRequest(sensitivity))
    }

    private func voicePost(_ action: String, body: some Encodable) throws -> URLRequest {
        var request = URLRequest(url: apiURL("voice", action))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(body)
        return request
    }

    private func decoded<T: Decodable>(_ request: URLRequest) async throws -> T {
        do {
            let (payload, _) = try await data(for: request)
            return try JSONDecoder().decode(T.self, from: payload)
        } catch {
            throw readable(error)
        }
    }
}
