import SwiftUI

/// Text screen with style parity to the web send field: text, font
/// (5x8/6x12/8x16), alignment and color, sent as
/// POST /message {type:"message", data, font, align, color} - debounced
/// 500 ms like the web frontend. Empty text sends nothing.
struct TextScreenView: View {
    @Environment(\.uschiClient) private var client

    @State private var text = ""
    @State private var font: DrawFont = .f5x8
    @State private var align: TextAlign = .left
    @State private var colorHex = "#FFFFFF"
    @State private var debouncer = Debouncer()
    @State private var sendError: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextEditor(text: $text)
                        .frame(minHeight: 100)
                        .onChange(of: text) { scheduleSend() }
                } header: {
                    Text("Text")
                } footer: {
                    Text("Wird nach 500 ms ohne weiteres Tippen an Uschi gesendet. Schrift und Ausrichtung stehen in der Werkzeugleiste.")
                }

                Section("Farbe") {
                    ColorSwatches(selection: $colorHex)
                        .onChange(of: colorHex) { scheduleSend() }
                }

                Section {
                    Button(role: .destructive) {
                        clearText()
                    } label: {
                        Label("Text löschen", systemImage: "eraser")
                    }
                }

                if let sendError {
                    Section {
                        Label(sendError, systemImage: "exclamationmark.triangle")
                            .foregroundStyle(.red)
                    }
                }
            }
            .navigationTitle("Text")
            .toolbar {
                ToolbarItemGroup(placement: .primaryAction) {
                    alignmentPicker
                    fontMenu
                }
            }
        }
    }

    /// Alignment as icon-only segmented control: a small set of peer
    /// choices that benefit from remaining visible (spec: commands).
    private var alignmentPicker: some View {
        Picker("Ausrichtung", selection: $align) {
            Image(systemName: "text.alignleft").tag(TextAlign.left)
            Image(systemName: "text.aligncenter").tag(TextAlign.center)
            Image(systemName: "text.alignright").tag(TextAlign.right)
        }
        .pickerStyle(.segmented)
        .frame(width: 132)
        .onChange(of: align) { scheduleSend() }
        .accessibilityLabel("Ausrichtung")
        .accessibilityValue(align.label)
    }

    /// Font as a menu with a checkmark on the current size; icon-only
    /// label carries a localized accessibility name (spec).
    private var fontMenu: some View {
        Menu {
            Picker("Schrift", selection: $font) {
                ForEach(DrawFont.allCases) { font in
                    Text(font.rawValue).tag(font)
                }
            }
        } label: {
            Image(systemName: "textformat.size")
        }
        .onChange(of: font) { scheduleSend() }
        .accessibilityLabel("Schriftgröße")
        .accessibilityValue(font.rawValue)
    }

    private func scheduleSend() {
        sendError = nil
        guard !text.isEmpty else {
            debouncer.cancel()
            return
        }
        let body = MessageBody(
            data: text, font: font.rawValue, align: align.rawValue, color: colorHex
        )
        debouncer.schedule { [client] in
            Task {
                do {
                    try await client.sendMessage(body)
                } catch {
                    sendError = "Senden fehlgeschlagen: \(error.localizedDescription)"
                }
            }
        }
    }

    private func clearText() {
        debouncer.cancel()
        text = ""
        sendError = nil
        Task {
            do {
                try await client.clearText()
            } catch {
                sendError = "Löschen fehlgeschlagen: \(error.localizedDescription)"
            }
        }
    }
}

/// The fixed swatch palette plus a free color picker, bound to a
/// "#rrggbb" string (the wire format). The selected swatch is the
/// current selection - accent ring per spec.
struct ColorSwatches: View {
    @Binding var selection: String

    var body: some View {
        VStack(spacing: 10) {
            ColorPicker(
                "Farbe",
                selection: Binding(
                    get: { Color(hex: selection) ?? .white },
                    set: { selection = $0.hexString }
                )
            )
            HStack(spacing: 10) {
                ForEach(colorSwatches, id: \.self) { hex in
                    Button {
                        selection = hex
                    } label: {
                        RoundedRectangle(cornerRadius: 8)
                            .fill(Color(hex: hex) ?? .white)
                            .aspectRatio(1, contentMode: .fit)
                            .overlay {
                                RoundedRectangle(cornerRadius: 8)
                                    .strokeBorder(
                                        selection == hex ? Color.accentColor : Color.clear,
                                        lineWidth: 2
                                    )
                            }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Farbe \(hex)")
                    .accessibilityAddTraits(selection == hex ? .isSelected : [])
                }
            }
            Text(selection)
                .font(.caption.monospaced())
                .foregroundStyle(.secondary)
        }
    }
}
