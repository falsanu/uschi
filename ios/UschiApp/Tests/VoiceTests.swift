import Testing
import Foundation
// shared tests compile into both app modules (issue #49)
#if os(iOS)
@testable import UschiApp
#else
@testable import UschiMenuBar
#endif

private let base = URL(string: "http://klaus.local:3000")!

@MainActor
private final class FakeRecorder: VoiceRecording {
    var allowed = true
    var log: [String] = []
    func requestPermission() async -> Bool { allowed }
    func start() throws { log.append("start") }
    func stop() -> Data? { log.append("stop"); return Data("RIFF".utf8) }
    func cancel() { log.append("cancel") }
}

/// Answers on its own, apart from the StubURLProtocol other suites share.
private final class VoiceStub: URLProtocol {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        let path = request.url!.path
        var body = #"{"muted":false,"listening":true,"sensitivity":4,"captureDevice":"mic","wakeword":"m"}"#
        if path == "/api/voice", request.httpMethod == "POST" {
            body = #"{"transcript":"starte Lava","reply":"Okay, Lava."}"#
        } else if path == "/api/voice/mute" {
            body = #"{"muted":true,"listening":false,"sensitivity":4,"captureDevice":"mic","wakeword":"m"}"#
        }
        let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}

@MainActor
private func makeModel(_ recorder: FakeRecorder, minDuration: TimeInterval = 0, maxDuration: TimeInterval = 30, showAnswerFor: TimeInterval = 20) -> VoiceModel {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [VoiceStub.self]
    return VoiceModel(
        client: UschiClient(baseURL: base, configuration: configuration),
        recorder: recorder, minDuration: minDuration, maxDuration: maxDuration, showAnswerFor: showAnswerFor
    )
}

@Test func voiceRequestsMatchTheServerRoutes() throws {
    let client = UschiClient(baseURL: base)
    let upload = client.voiceUploadRequest(wav: Data("RIFF".utf8))
    #expect(upload.url?.absoluteString == "http://klaus.local:3000/api/voice")
    #expect(upload.httpMethod == "POST")
    #expect(upload.value(forHTTPHeaderField: "Content-Type") == "audio/wav")
    #expect(upload.httpBody == Data("RIFF".utf8))

    let mute = try client.voiceMuteRequest(true)
    #expect(mute.url?.path == "/api/voice/mute")
    #expect(String(data: mute.httpBody!, encoding: .utf8) == #"{"muted":true}"#)
    let sensitivity = try client.voiceSensitivityRequest(3)
    #expect(sensitivity.url?.path == "/api/voice/sensitivity")
    #expect(String(data: sensitivity.httpBody!, encoding: .utf8) == #"{"sensitivity":3}"#)
}

@MainActor
@Test func holdingRecordsAndLettingGoSends() async {
    let recorder = FakeRecorder()
    let model = makeModel(recorder)
    model.press()
    await model.work?.value
    #expect(model.phase == .recording)
    model.release()
    #expect(model.phase == .sending)
    await model.work?.value
    #expect(recorder.log == ["start", "stop"])
    #expect(model.answer == VoiceAnswer(transcript: "starte Lava", reply: "Okay, Lava."))
    #expect(model.errorText == nil)
    #expect(model.phase == .idle)
}

@MainActor
@Test func aTapSendsNothing() async {
    // let go before the microphone is open
    let recorder = FakeRecorder()
    let model = makeModel(recorder)
    model.press()
    model.release()
    await model.work?.value
    #expect(recorder.log.isEmpty)
    #expect(model.phase == .idle)
    #expect(model.hint == VoiceModel.tapHint)

    // let go right after
    let short = makeModel(recorder, minDuration: 5)
    short.press()
    await short.work?.value
    short.release()
    #expect(recorder.log == ["start", "cancel"])
    #expect(short.phase == .idle)
}

@MainActor
@Test func withoutPermissionItSaysWhy() async {
    let recorder = FakeRecorder()
    recorder.allowed = false
    let model = makeModel(recorder)
    model.press()
    await model.work?.value
    #expect(model.phase == .idle)
    #expect(model.errorText?.contains("Mikrofon") == true)
    #expect(recorder.log.isEmpty)
}

@MainActor
@Test func aForgottenButtonEndsByItself() async {
    let recorder = FakeRecorder()
    let model = makeModel(recorder, maxDuration: 0.05)
    model.press()
    await model.work?.value
    for _ in 0..<100 where model.answer == nil {
        try? await Task.sleep(for: .milliseconds(20))
    }
    #expect(recorder.log == ["start", "stop"])
    #expect(model.answer != nil)
}

@MainActor
@Test func theAnswerMakesRoomAgain() async {
    let model = makeModel(FakeRecorder(), showAnswerFor: 0.2)
    model.press()
    await model.work?.value
    model.release()
    await model.work?.value
    #expect(model.answer != nil)
    for _ in 0..<100 where model.answer != nil {
        try? await Task.sleep(for: .milliseconds(20))
    }
    #expect(model.answer == nil)
}

@MainActor
@Test func theEarsFollowTheServer() async {
    let model = makeModel(FakeRecorder())
    #expect(model.listening == false)
    await model.refresh()
    #expect(model.listening)
    #expect(model.hasWakeword)
    #expect(model.sensitivity == 4)

    // dragging: a refresh must not pull the knob away
    await model.sensitivityEditing(true)
    model.sensitivity = 9
    await model.refresh()
    #expect(model.sensitivity == 9)
    await model.sensitivityEditing(false)
    #expect(model.sensitivity == 4) // what the server saved

    await model.setMuted(true)
    #expect(model.muted)
    #expect(!model.listening)
}
