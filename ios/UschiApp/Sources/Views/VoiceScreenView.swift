import SwiftUI

/// Voice screen (#2): push-to-talk with the iPhone's microphone, and
/// Uschi's own ears on the Pi - the "Hey Uschi" switch and how easily
/// she wakes up.
struct VoiceScreenView: View {
    @ObservedObject var model: VoiceModel

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    PushToTalkButton(model: model)
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                } footer: {
                    Text("Zum Beispiel „starte Lagerfeuer“ oder „füge Milch zu Jans Todo-Liste hinzu“. Uschi antwortet laut am Raspberry Pi.")
                }

                if !VoiceAnswerView.isEmpty(model) {
                    Section { VoiceAnswerView(model: model) }
                }

                Section {
                    StatusLine(text: earsText, color: model.listening ? .green : .red)
                    if model.hasEars {
                        Toggle("Uschi hört zu", isOn: Binding(
                            get: { !model.muted },
                            set: { on in Task { await model.setMuted(!on) } }
                        ))
                    }
                    if model.hasWakeword {
                        SensitivitySlider(model: model)
                    }
                } header: {
                    Text("Hey Uschi")
                } footer: {
                    if model.hasWakeword {
                        Text("Wacht Uschi zu oft von allein auf, stell die Empfindlichkeit niedriger. Überhört sie dich, stell sie höher.")
                    }
                }
            }
            .navigationTitle("Sprechen")
            .refreshable { await model.refresh() }
        }
    }

    private var earsText: String {
        guard model.status != nil else { return "Uschi ist nicht erreichbar" }
        if model.listening { return "Hört auf „Hey Uschi“" }
        if !model.hasEars { return "Kein Mikrofon am Raspberry Pi" }
        return model.muted ? "Hört nicht zu" : "Hört gerade nicht zu"
    }
}
