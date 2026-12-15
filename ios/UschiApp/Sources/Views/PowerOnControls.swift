import SwiftUI

/// The "Ein" button of the unreachable states (issue #48) plus the
/// progress of the power-on flow: switching the "Uschi" plug in Apple
/// Home, then waiting for the Pi to boot. One shared PowerOnModel, so
/// every screen shows the same run.
struct PowerOnControls: View {
    @EnvironmentObject private var power: PowerOnModel
    /// Runs once Uschi answers again (reload the screen's data).
    var onOnline: @MainActor () async -> Void = {}

    var body: some View {
        VStack(spacing: 12) {
            switch power.state {
            case .idle:
                onButton
            case .switching:
                ProgressView("Schalte Uschi ein…")
            case .booting(let elapsed):
                ProgressView(
                    value: Double(min(elapsed, timeoutSeconds)),
                    total: Double(timeoutSeconds)
                ) {
                    Text("Uschi startet…")
                } currentValueLabel: {
                    Text("\(elapsed) s")
                        .monospacedDigit()
                }
                .frame(maxWidth: 240)
                .accessibilityLabel("Uschi startet, \(elapsed) Sekunden")
            case .online:
                Label("Uschi ist erreichbar", systemImage: "checkmark.circle")
                    .foregroundStyle(.green)
            case .failed(let message):
                Text(message)
                    .font(.footnote)
                    .foregroundStyle(.red)
                    .multilineTextAlignment(.center)
                onButton
            }
        }
    }

    private var timeoutSeconds: Int {
        Int(PowerOnModel.timeout.components.seconds)
    }

    // USCHI_IOS_DESIGN.md "Primary button": bordered prominent, app
    // tint, semibold subheadline
    private var onButton: some View {
        Button {
            power.powerOn(onOnline: onOnline)
        } label: {
            Label("Ein", systemImage: "power")
                .labelStyle(.titleAndIcon) // a Form row hides the icon otherwise
                .font(.subheadline.weight(.semibold))
        }
        .buttonStyle(.borderedProminent)
        .disabled(power.isBusy)
        .accessibilityHint("Schaltet die Steckdose „\(PowerOnModel.deviceName)“ in Apple Home ein")
    }
}

/// The start page card (issue #48): shown only when Uschi does not
/// answer - "Uschi ist aus" with the "Ein" button when the plug is off
/// (or unreadable), "antwortet nicht" with a re-check when the plug is
/// on anyway, and the progress while the flow runs.
struct PowerOnCard: View {
    @EnvironmentObject private var power: PowerOnModel
    var onOnline: @MainActor () async -> Void = {}

    private var visible: Bool {
        power.state != .idle || power.availability.offersPowerOn || power.availability == .notResponding
    }

    var body: some View {
        if visible {
            VStack(alignment: .leading, spacing: 12) {
                // design "Heading": accent symbol in a 22 pt column, title
                HStack(spacing: 10) {
                    Image(systemName: symbol)
                        .font(.headline)
                        .foregroundStyle(.tint)
                        .frame(width: 22)
                        .accessibilityHidden(true)
                    Text(title)
                        .font(.headline)
                    Spacer(minLength: 8)
                }
                Text(message)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                Group {
                    if power.availability == .notResponding && power.state == .idle {
                        Button("Erneut prüfen") {
                            Task { await power.refresh() }
                        }
                        .buttonStyle(.bordered)
                    } else {
                        PowerOnControls(onOnline: onOnline)
                    }
                }
                .frame(maxWidth: .infinity)
            }
            .padding(.horizontal, 24)
            .padding(.vertical, 22)
            .background(.thinMaterial, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .accessibilityElement(children: .contain)
        }
    }

    private var symbol: String {
        power.availability == .notResponding ? "exclamationmark.triangle" : "power"
    }

    private var title: String {
        if power.isBusy { return "Uschi wird eingeschaltet" }
        switch power.availability {
        case .off: return "Uschi ist aus"
        case .notResponding: return "Uschi antwortet nicht"
        default: return "Uschi nicht erreichbar"
        }
    }

    private var message: String {
        if power.isBusy {
            return "Der Raspberry Pi braucht etwa eine halbe Minute zum Starten."
        }
        switch power.availability {
        case .off:
            return "Die Steckdose „\(PowerOnModel.deviceName)“ in Apple Home ist aus."
        case .notResponding:
            return "Die Steckdose „\(PowerOnModel.deviceName)“ ist an, aber Uschi antwortet nicht. Vielleicht startet sie gerade."
        default:
            return "Keine Verbindung zum Uschi-Server. „Ein“ schaltet die Steckdose „\(PowerOnModel.deviceName)“ in Apple Home ein."
        }
    }
}
