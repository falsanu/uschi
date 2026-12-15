import Foundation

/// Switches the power of the Pi on - in the app the "Uschi" smart plug
/// in Apple Home (issue #48). Injectable so the flow is testable
/// without HomeKit.
protocol PowerSwitch {
    func turnOn() async throws
    /// The plug's current power state; throws when it cannot be read
    /// (no access, no home, no such device).
    func isOn() async throws -> Bool
}

/// Why switching the plug failed, phrased for the user.
enum PowerSwitchError: LocalizedError, Equatable {
    case notAuthorized
    case noHome
    case deviceNotFound(String)
    case noPowerControl(String)
    case writeFailed(String)
    case unsupported

    var errorDescription: String? {
        switch self {
        case .notAuthorized:
            return "Kein Zugriff auf Apple Home. Bitte in den iOS-Einstellungen → Apps → Uschi → Home erlauben."
        case .noHome:
            // HomeKit can report "authorized" with zero homes after a
            // denied prompt (seen in the simulator): name both causes
            return "Kein Zuhause in Apple Home gefunden. Falls der Zugriff abgelehnt wurde: iOS-Einstellungen → Apps → Uschi → Home erlauben."
        case .deviceNotFound(let name):
            return "Kein Gerät „\(name)“ in Apple Home gefunden."
        case .noPowerControl(let name):
            return "„\(name)“ lässt sich nicht ein- und ausschalten."
        case .writeFailed(let reason):
            return "Einschalten fehlgeschlagen: \(reason)"
        case .unsupported:
            return "Apple Home ist auf diesem Gerät nicht verfügbar."
        }
    }
}

/// The power-on flow behind the "Ein" button: switch the plug on, then
/// poll the webserver until it answers (the Pi needs ~20-30 s to boot),
/// giving up after `timeout`.
///
/// unreachable (idle) → switching → booting → online
///                          ↘ failed     ↘ failed (timeout)
@MainActor
final class PowerOnModel: ObservableObject {
    /// What the start page knows about Uschi (refresh()).
    enum Availability: Equatable {
        /// not checked yet, or a check is running
        case unknown
        /// the webserver answers: nothing to show
        case online
        /// no answer and the plug is off: offer "Ein"
        case off
        /// no answer although the plug is on: booting or hung, "Ein"
        /// would change nothing
        case notResponding
        /// no answer, plug state unreadable: offer "Ein" anyway
        case unreachable

        /// Whether the start page offers the "Ein" button.
        var offersPowerOn: Bool { self == .off || self == .unreachable }
    }

    enum State: Equatable {
        case idle
        case switching
        case booting(elapsed: Int)
        case online
        case failed(String)
    }

    /// The Apple Home device that powers the Pi.
    nonisolated static let deviceName = "Uschi"
    nonisolated static let pollInterval: Duration = .seconds(2)
    nonisolated static let timeout: Duration = .seconds(90)

    @Published private(set) var state: State = .idle
    @Published private(set) var availability: Availability = .unknown

    private let powerSwitch: PowerSwitch
    private let probe: () async -> Bool
    private let sleep: (Duration) async throws -> Void
    /// Monotonic time since an arbitrary start; injectable for tests.
    private let now: () -> Duration
    private let pollInterval: Duration
    private let timeout: Duration
    private var task: Task<Void, Never>?

    init(
        powerSwitch: PowerSwitch,
        probe: @escaping () async -> Bool,
        pollInterval: Duration = PowerOnModel.pollInterval,
        timeout: Duration = PowerOnModel.timeout,
        sleep: @escaping (Duration) async throws -> Void = { try await Task.sleep(for: $0) },
        now: @escaping () -> Duration = PowerOnModel.monotonicNow
    ) {
        self.powerSwitch = powerSwitch
        self.probe = probe
        self.pollInterval = pollInterval
        self.timeout = timeout
        self.sleep = sleep
        self.now = now
    }

    private nonisolated static let clockStart = ContinuousClock.now
    nonisolated static func monotonicNow() -> Duration {
        ContinuousClock.now - clockStart
    }

    /// True while the flow runs: the button is disabled then.
    var isBusy: Bool {
        switch state {
        case .switching, .booting: return true
        default: return false
        }
    }

    /// Checks whether Uschi answers; only when not, asks HomeKit about
    /// the plug - so the HomeKit permission prompt never shows while
    /// the Pi runs. Skipped while the power-on flow runs.
    func refresh() async {
        guard !isBusy else { return }
        if await probe() {
            availability = .online
            return
        }
        do {
            availability = try await powerSwitch.isOn() ? .notResponding : .off
        } catch {
            availability = .unreachable
        }
    }

    /// Starts the flow; a second tap while it runs is ignored.
    /// `onOnline` runs once the webserver answers (e.g. reload the screen).
    func powerOn(onOnline: @escaping @MainActor () async -> Void = {}) {
        guard !isBusy else { return }
        task = Task { await run(onOnline: onOnline) }
    }

    /// Awaitable variant for tests.
    func run(onOnline: @escaping @MainActor () async -> Void = {}) async {
        state = .switching
        do {
            try await powerSwitch.turnOn()
        } catch {
            state = .failed(error.localizedDescription)
            return
        }
        // wall time, not the sum of the sleeps: a probe against a host
        // that is still down can itself take seconds
        let started = now()
        var elapsed: Duration = .zero
        state = .booting(elapsed: 0)
        while elapsed < timeout {
            if await probe() {
                state = .online
                availability = .online
                await onOnline()
                // ready for the next outage: the button, not a stale "online"
                state = .idle
                return
            }
            do {
                try await sleep(pollInterval)
            } catch {
                state = .idle // cancelled
                return
            }
            elapsed = now() - started
            state = .booting(elapsed: Int(elapsed.components.seconds))
        }
        state = .failed("Uschi antwortet nach \(Int(timeout.components.seconds)) s noch nicht. Läuft die Steckdose?")
    }

    /// Back to the button, e.g. after the user read the error.
    func reset() {
        task?.cancel()
        task = nil
        state = .idle
    }
}
