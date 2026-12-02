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
            ZStack {
                UschiTheme.background.ignoresSafeArea()
                ScrollView {
                    VStack(spacing: 12) {
                        panel("Text") {
                            TextEditor(text: $text)
                                .scrollContentBackground(.hidden)
                                .background(UschiTheme.panelHighlight)
                                .clipShape(RoundedRectangle(cornerRadius: 10))
                                .frame(minHeight: 100)
                                .onChange(of: text) { scheduleSend() }
                                .overlay(alignment: .bottom) {
                                    Text("Automatischer Versand nach 500 ms")
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)
                                        .padding(.horizontal, 10)
                                        .padding(.bottom, 6)
                                }
                        }

                        panel("Schrift") {
                            VStack(spacing: 12) {
                                Picker("Font", selection: $font) {
                                    ForEach(DrawFont.allCases) { font in
                                        Text(font.rawValue).tag(font)
                                    }
                                }
                                .pickerStyle(.segmented)
                                .onChange(of: font) { scheduleSend() }

                                Picker("Ausrichtung", selection: $align) {
                                    Text("Links").tag(TextAlign.left)
                                    Text("Mitte").tag(TextAlign.center)
                                    Text("Rechts").tag(TextAlign.right)
                                }
                                .pickerStyle(.segmented)
                                .onChange(of: align) { scheduleSend() }
                            }
                        }

                        panel("Farbe") {
                            ColorSwatches(selection: $colorHex)
                                .onChange(of: colorHex) { scheduleSend() }
                        }

                        Button(role: .destructive) {
                            clearText()
                        } label: {
                            Label("Text löschen", systemImage: "eraser")
                        }
                        .buttonStyle(PanelButtonStyle(destructive: true))
                        .padding(.horizontal, 14)

                        if let sendError {
                            StatusChip(text: sendError, state: .warning)
                                .padding(.horizontal, 14)
                        }
                    }
                    .padding(.bottom, 24)
                }
            }
            .navigationTitle("Text")
        }
    }

    private func panel(_ title: String, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            PanelTitle(title)
            content()
        }
        .panel()
        .padding(.horizontal, 14)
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
/// "#rrggbb" string (the wire format).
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
                                        selection == hex ? UschiTheme.accent : UschiTheme.panelStroke,
                                        lineWidth: selection == hex ? 2 : 1
                                    )
                            }
                    }
                    .buttonStyle(.plain)
                }
            }
            Text(selection)
                .font(.caption.monospaced())
                .foregroundStyle(.secondary)
        }
    }
}
