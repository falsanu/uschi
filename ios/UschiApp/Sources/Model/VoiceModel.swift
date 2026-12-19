import Foundation

/// Voice (#2) for the iOS app and the menu bar: push-to-talk with the
/// device's microphone, and Uschi's own ears on the Pi (listening dot,
/// "nicht zuhören", wake-word sensitivity). Uschi answers aloud on the
/// Pi; the app shows what she understood and said.
@MainActor
final class VoiceModel: ObservableObject {
    enum Phase: Equatable {
        case idle, starting, recording, sending
    }

    static let sensitivityRange: ClosedRange<Double> = 1...10
    static let tapHint = "Zum Sprechen gedrückt halten."

    @Published private(set) var status: VoiceStatus?
    @Published private(set) var phase: Phase = .idle
    @Published private(set) var answer: VoiceAnswer?
    @Published private(set) var errorText: String?
    @Published private(set) var hint: String?
    /// The slider's position; follows the server unless the user drags.
    @Published var sensitivity: Double = 7

    private let client: UschiClient
    private let recorder: VoiceRecording
    private let minDuration: TimeInterval
    private let maxDuration: TimeInterval
    private let showAnswerFor: TimeInterval
    private var pressed = false
    private var startedAt = Date()
    private var editing = false
    private var limit: Task<Void, Never>?
    /// The running start or upload (tests wait for it).
    private(set) var work: Task<Void, Never>?

    init(
        client: UschiClient,
        recorder: VoiceRecording? = nil,
        minDuration: TimeInterval = 0.4,
        maxDuration: TimeInterval = 30,
        showAnswerFor: TimeInterval = 20
    ) {
        self.client = client
        self.recorder = recorder ?? VoiceRecorder()
        self.minDuration = minDuration
        self.maxDuration = maxDuration
        self.showAnswerFor = showAnswerFor
    }

    /// "Hey Uschi" works right now; false also while she is unreachable.
    var listening: Bool { status?.listening == true }
    var muted: Bool { status?.muted == true }
    /// The Pi has a microphone, so the switch means something.
    var hasEars: Bool { status?.captureDevice != nil }
    var hasWakeword: Bool { hasEars && status?.wakeword != nil && status?.sensitivity != nil }

    // MARK: push-to-talk

    func press() {
        guard phase == .idle else { return }
        pressed = true
        phase = .starting
        errorText = nil
        hint = nil
        work = Task { await begin() }
    }

    func release() {
        pressed = false
        if phase == .recording { finish() }
    }

    /// VoiceOver cannot hold a button: one activation starts, the next ends.
    func toggle() {
        if phase == .recording { release() } else { press() }
    }

    private func begin() async {
        guard await recorder.requestPermission() else {
            phase = .idle
            errorText = "Uschi darf das Mikrofon nicht benutzen. Du kannst es in den Systemeinstellungen erlauben."
            return
        }
        // let go already (a tap, or while the permission question was up)
        guard pressed else {
            phase = .idle
            hint = Self.tapHint
            return
        }
        do {
            try recorder.start()
        } catch {
            phase = .idle
            errorText = error.localizedDescription
            return
        }
        startedAt = Date()
        phase = .recording
        answer = nil
        limit = Task { [maxDuration] in
            try? await Task.sleep(for: .seconds(maxDuration))
            if !Task.isCancelled, self.phase == .recording { self.finish() }
        }
    }

    private func finish() {
        limit?.cancel()
        guard Date().timeIntervalSince(startedAt) >= minDuration else {
            recorder.cancel()
            phase = .idle
            hint = Self.tapHint
            return
        }
        guard let wav = recorder.stop() else {
            phase = .idle
            errorText = VoiceError.noRecording.localizedDescription
            return
        }
        phase = .sending
        work = Task {
            do {
                let result = try await client.sendVoice(wav: wav)
                answer = result
                if result.reply == nil { errorText = result.error }
                hideLater(result)
            } catch {
                errorText = error.localizedDescription
            }
            phase = .idle
        }
    }

    /// The answer makes room for the modules again after a while.
    private func hideLater(_ shown: VoiceAnswer) {
        Task { [showAnswerFor] in
            try? await Task.sleep(for: .seconds(showAnswerFor))
            if phase == .idle, answer == shown { answer = nil }
        }
    }

    // MARK: the ears on the Pi

    /// Keeps the dot current while a view is on screen.
    func watch() async {
        while !Task.isCancelled {
            await refresh()
            try? await Task.sleep(for: .seconds(3))
        }
    }

    func refresh() async {
        let fresh = try? await client.fetchVoiceStatus()
        if !Task.isCancelled { show(fresh) }
    }

    func setMuted(_ muted: Bool) async {
        do {
            show(try await client.setVoiceMuted(muted))
            errorText = nil
        } catch {
            errorText = error.localizedDescription
        }
    }

    /// For `Slider(onEditingChanged:)`: saves when the user lets go.
    func sensitivityEditing(_ isEditing: Bool) async {
        editing = true
        guard !isEditing else { return }
        do {
            let saved = try await client.setVoiceSensitivity(Int(sensitivity.rounded()))
            editing = false
            show(saved)
            errorText = nil
        } catch {
            editing = false
            errorText = error.localizedDescription
        }
    }

    private func show(_ fresh: VoiceStatus?) {
        if status != fresh { status = fresh }
        if !editing, let value = fresh?.sensitivity, Double(value) != sensitivity {
            sensitivity = Double(value)
        }
    }
}
