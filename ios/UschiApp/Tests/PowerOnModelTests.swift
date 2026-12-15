import Testing
import Foundation
// shared tests compile into both app modules (issue #49)
#if os(iOS)
@testable import UschiApp
#else
@testable import UschiMenuBar
#endif

/// The "Ein" flow (issue #48): unreachable → switch the plug on →
/// poll until Uschi answers, or give up after the timeout.
@MainActor
@Suite
struct PowerOnModelTests {
    final class FakeSwitch: PowerSwitch {
        var error: Error?
        var calls = 0
        /// nil: the plug state is unreadable
        var plugOn: Bool? = false
        var reads = 0
        func turnOn() async throws {
            calls += 1
            if let error { throw error }
        }
        func isOn() async throws -> Bool {
            reads += 1
            guard let plugOn else { throw PowerSwitchError.deviceNotFound("Uschi") }
            return plugOn
        }
    }

    /// Answers false `offlineProbes` times, then true; records the
    /// states seen at every probe.
    final class FakeBoot {
        var offlineProbes: Int
        var probes = 0
        init(offlineProbes: Int) { self.offlineProbes = offlineProbes }
        func probe() -> Bool {
            probes += 1
            return probes > offlineProbes
        }
    }

    private func makeModel(
        _ powerSwitch: FakeSwitch,
        _ boot: FakeBoot,
        sleeps: SleepLog = SleepLog()
    ) -> PowerOnModel {
        PowerOnModel(
            powerSwitch: powerSwitch,
            probe: { boot.probe() },
            pollInterval: .seconds(2),
            timeout: .seconds(90),
            sleep: { duration in sleeps.record(duration) },
            now: { sleeps.clock }
        )
    }

    /// Fake time: sleeping advances it, a slow probe can add more.
    final class SleepLog {
        var total: Duration = .zero
        var count = 0
        var clock: Duration = .zero
        func record(_ duration: Duration) {
            total += duration
            count += 1
            clock += duration
        }
    }

    // MARK: - refresh(): what the start page shows

    @Test func reachableUschiNeedsNoCardAndNoHomeKit() async {
        let powerSwitch = FakeSwitch()
        let model = makeModel(powerSwitch, FakeBoot(offlineProbes: 0))
        await model.refresh()
        #expect(model.availability == .online)
        #expect(model.availability.offersPowerOn == false)
        #expect(powerSwitch.reads == 0) // no HomeKit prompt while the Pi runs
    }

    @Test func unreachableWithThePlugOffOffersEin() async {
        let powerSwitch = FakeSwitch()
        powerSwitch.plugOn = false
        let model = makeModel(powerSwitch, FakeBoot(offlineProbes: .max))
        await model.refresh()
        #expect(model.availability == .off)
        #expect(model.availability.offersPowerOn)
    }

    @Test func unreachableWithThePlugOnOffersNoEin() async {
        let powerSwitch = FakeSwitch()
        powerSwitch.plugOn = true
        let model = makeModel(powerSwitch, FakeBoot(offlineProbes: .max))
        await model.refresh()
        #expect(model.availability == .notResponding)
        #expect(model.availability.offersPowerOn == false)
    }

    @Test func unreadablePlugStillOffersEin() async {
        let powerSwitch = FakeSwitch()
        powerSwitch.plugOn = nil
        let model = makeModel(powerSwitch, FakeBoot(offlineProbes: .max))
        await model.refresh()
        #expect(model.availability == .unreachable)
        #expect(model.availability.offersPowerOn)
    }

    @Test func aSuccessfulPowerOnMarksUschiOnline() async {
        let powerSwitch = FakeSwitch()
        let boot = FakeBoot(offlineProbes: 1)
        let model = makeModel(powerSwitch, boot)
        await model.refresh() // probe 1: down, plug off
        #expect(model.availability == .off)
        await model.run()     // probe 2: up
        #expect(model.availability == .online)
        #expect(model.state == .idle)
    }

    @Test func startsIdle() {
        let model = makeModel(FakeSwitch(), FakeBoot(offlineProbes: 0))
        #expect(model.state == .idle)
        #expect(model.isBusy == false)
    }

    @Test func switchesOnPollsUntilOnlineThenRunsOnOnlineAndResets() async {
        let powerSwitch = FakeSwitch()
        let boot = FakeBoot(offlineProbes: 12) // ~24 s boot
        let sleeps = SleepLog()
        let model = makeModel(powerSwitch, boot, sleeps: sleeps)
        var onlineCalls = 0
        var stateAtOnline: PowerOnModel.State?
        await model.run {
            onlineCalls += 1
            stateAtOnline = model.state
        }
        #expect(powerSwitch.calls == 1)
        #expect(boot.probes == 13)
        #expect(sleeps.count == 12)
        #expect(sleeps.total == .seconds(24))
        #expect(onlineCalls == 1)
        #expect(stateAtOnline == .online)
        #expect(model.state == .idle) // ready for the next outage
    }

    @Test func alreadyOnlineNeedsNoWait() async {
        let sleeps = SleepLog()
        let model = makeModel(FakeSwitch(), FakeBoot(offlineProbes: 0), sleeps: sleeps)
        await model.run()
        #expect(sleeps.count == 0)
        #expect(model.state == .idle)
    }

    @Test func givesUpAfterTheTimeout() async {
        let boot = FakeBoot(offlineProbes: .max)
        let sleeps = SleepLog()
        let model = makeModel(FakeSwitch(), boot, sleeps: sleeps)
        var onlineCalls = 0
        await model.run { onlineCalls += 1 }
        #expect(sleeps.total == .seconds(90))
        #expect(onlineCalls == 0)
        guard case .failed(let message) = model.state else {
            Issue.record("expected failed, got \(model.state)")
            return
        }
        #expect(message.contains("90 s"))
    }

    @Test func aFailingSwitchIsAnErrorNotACrash() async {
        let powerSwitch = FakeSwitch()
        powerSwitch.error = PowerSwitchError.notAuthorized
        let boot = FakeBoot(offlineProbes: 0)
        let model = makeModel(powerSwitch, boot)
        await model.run()
        #expect(boot.probes == 0) // never polls without power
        #expect(model.state == .failed(PowerSwitchError.notAuthorized.errorDescription!))
    }

    @Test func missingDeviceNamesTheDevice() {
        let message = PowerSwitchError.deviceNotFound("Uschi").errorDescription ?? ""
        #expect(message.contains("„Uschi“"))
    }

    @Test func reportsBootProgressWhileWaiting() async {
        let boot = FakeBoot(offlineProbes: 3)
        let sleeps = SleepLog()
        var seen: [PowerOnModel.State] = []
        var model: PowerOnModel!
        model = PowerOnModel(
            powerSwitch: FakeSwitch(),
            probe: {
                seen.append(model.state)
                return boot.probe()
            },
            sleep: { sleeps.record($0) },
            now: { sleeps.clock }
        )
        await model.run()
        #expect(seen == [
            .booting(elapsed: 0),
            .booting(elapsed: 2),
            .booting(elapsed: 4),
            .booting(elapsed: 6),
        ])
    }

    @Test func slowProbesCountAgainstTheTimeout() async {
        // every probe hangs 6 s (request timeout) before failing: the
        // 90 s budget is wall time, so far fewer than 45 probes run
        let sleeps = SleepLog()
        var probes = 0
        let model = PowerOnModel(
            powerSwitch: FakeSwitch(),
            probe: {
                probes += 1
                sleeps.clock += .seconds(6)
                return false
            },
            sleep: { sleeps.record($0) },
            now: { sleeps.clock }
        )
        await model.run()
        #expect(probes == 12) // 12 × (6 s probe + 2 s pause) = 96 s ≥ 90 s
        guard case .failed = model.state else {
            Issue.record("expected failed, got \(model.state)")
            return
        }
    }

    @Test func requestsThatDecideReachabilityTimeOutQuickly() throws {
        let client = UschiClient(baseURL: URL(string: "http://klaus.local:3000")!)
        #expect(try client.tasksRequest().timeoutInterval == UschiClient.reachabilityTimeout)
        #expect(try client.statusRequest().timeoutInterval == UschiClient.reachabilityTimeout)
        #expect(UschiClient.reachabilityTimeout <= 10)
    }

    @Test func cancelledWaitReturnsToIdle() async {
        let model = PowerOnModel(
            powerSwitch: FakeSwitch(),
            probe: { false },
            sleep: { _ in throw CancellationError() }
        )
        await model.run()
        #expect(model.state == .idle)
    }

    @Test func unsupportedPlatformExplainsItself() async {
        let model = PowerOnModel(powerSwitch: UnsupportedPowerSwitch(), probe: { true })
        await model.run()
        #expect(model.state == .failed(PowerSwitchError.unsupported.errorDescription!))
    }
}
