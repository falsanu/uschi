import AVFoundation

/// Seam over the microphone so the push-to-talk logic is testable.
@MainActor
protocol VoiceRecording {
    func requestPermission() async -> Bool
    func start() throws
    /// Ends the recording and returns it as a WAV file.
    func stop() -> Data?
    func cancel()
}

/// The device's microphone: 16 kHz mono WAV, the format the Pi's own
/// mic process sends too.
@MainActor
final class VoiceRecorder: VoiceRecording {
    private var recorder: AVAudioRecorder?
    private let file = FileManager.default.temporaryDirectory.appendingPathComponent("uschi-voice.wav")

    func requestPermission() async -> Bool {
        await AVAudioApplication.requestRecordPermission()
    }

    func start() throws {
        #if os(iOS)
        try AVAudioSession.sharedInstance().setCategory(.record, mode: .default)
        try AVAudioSession.sharedInstance().setActive(true)
        #endif
        let recorder = try AVAudioRecorder(url: file, settings: [
            AVFormatIDKey: kAudioFormatLinearPCM,
            AVSampleRateKey: 16_000,
            AVNumberOfChannelsKey: 1,
            AVLinearPCMBitDepthKey: 16,
            AVLinearPCMIsFloatKey: false,
            AVLinearPCMIsBigEndianKey: false,
        ])
        guard recorder.record() else {
            close()
            throw VoiceError.noRecording
        }
        self.recorder = recorder
    }

    func stop() -> Data? {
        recorder?.stop()
        let data = try? Data(contentsOf: file)
        close()
        return data
    }

    func cancel() {
        recorder?.stop()
        close()
    }

    /// Nothing stays on the device, and other audio may play again.
    private func close() {
        recorder = nil
        try? FileManager.default.removeItem(at: file)
        #if os(iOS)
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        #endif
    }
}

enum VoiceError: LocalizedError {
    case noRecording

    var errorDescription: String? { "Die Aufnahme konnte nicht gestartet werden." }
}
