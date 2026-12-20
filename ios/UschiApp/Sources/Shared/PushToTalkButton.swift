import SwiftUI

/// Hold to talk, let go to send (#2). Red while recording. VoiceOver
/// cannot hold a button, so there one activation starts and one ends.
struct PushToTalkButton: View {
    @ObservedObject var model: VoiceModel
    var minHeight: CGFloat = 50
    var cornerRadius: CGFloat = 14

    var body: some View {
        Button {} label: {
            HStack(spacing: 8) {
                if model.phase == .sending {
                    ProgressView()
                        .controlSize(.small)
                        .tint(.black)
                } else {
                    Image(systemName: recording ? "waveform" : "mic.fill")
                }
                Text(title)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .font(.callout.weight(.semibold))
            .padding(.horizontal, 12)
            .frame(maxWidth: .infinity, minHeight: minHeight)
        }
        .buttonStyle(ModuleButtonStyle(destructive: recording, cornerRadius: cornerRadius) { pressed in
            if pressed { model.press() } else { model.release() }
        })
        .disabled(model.phase == .sending)
        #if os(iOS)
        .sensoryFeedback(.impact, trigger: recording)
        #endif
        .accessibilityLabel(recording ? "Aufnahme beenden und senden" : "Mit Uschi sprechen")
        .accessibilityAction { model.toggle() }
    }

    private var recording: Bool { model.phase == .recording }

    private var title: String {
        switch model.phase {
        case .idle, .starting: return "Halten zum Sprechen"
        case .recording: return "Loslassen zum Senden"
        case .sending: return "Uschi denkt nach …"
        }
    }
}

/// What Uschi heard and answered, or why nothing happened.
struct VoiceAnswerView: View {
    @ObservedObject var model: VoiceModel

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if let transcript = model.answer?.transcript, !transcript.isEmpty {
                Text("Gehört: \(transcript)")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            if let reply = model.answer?.reply, !reply.isEmpty {
                Text(reply).font(.callout)
            }
            if let hint = model.hint {
                Text(hint)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            if let error = model.errorText {
                Label(error, systemImage: "exclamationmark.triangle.fill")
                    .font(.caption)
                    .foregroundStyle(.red)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    static func isEmpty(_ model: VoiceModel) -> Bool {
        model.answer == nil && model.hint == nil && model.errorText == nil
    }
}

/// How easily "Hey Uschi" wakes her on the Pi: 1 only loud calls, 10
/// also quiet ones (then also more false alarms).
struct SensitivitySlider: View {
    @ObservedObject var model: VoiceModel

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text("Empfindlichkeit")
                Spacer()
                Text("\(Int(model.sensitivity.rounded()))")
                    .monospacedDigit()
                    .foregroundStyle(.secondary)
            }
            .accessibilityHidden(true)
            Slider(value: $model.sensitivity, in: VoiceModel.sensitivityRange, step: 1) {
                Text("Empfindlichkeit")
            } onEditingChanged: { editing in
                Task { await model.sensitivityEditing(editing) }
            }
            .labelsHidden()
            .accessibilityValue("\(Int(model.sensitivity.rounded())) von 10")
            HStack {
                Text("Nur lautes Rufen")
                Spacer()
                Text("Auch leises Rufen")
            }
            .font(.caption)
            .foregroundStyle(.secondary)
            .accessibilityHidden(true)
        }
    }
}
