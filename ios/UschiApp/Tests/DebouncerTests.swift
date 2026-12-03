import Testing
import Foundation
// shared tests compile into both app modules (issue #49)
#if os(iOS)
@testable import UschiApp
#else
@testable import UschiMenuBar
#endif

/// The 500 ms send debounce of the text screen (here 50 ms so tests
/// stay fast): bursts collapse into one send carrying the last value.
@MainActor
@Test func coalescesBurstsIntoOneSend() async throws {
    let debouncer = Debouncer(interval: 0.05)
    var sent: [Int] = []
    debouncer.schedule { sent.append(1) }
    debouncer.schedule { sent.append(2) }
    debouncer.schedule { sent.append(3) }
    try await Task.sleep(nanoseconds: 200_000_000)
    #expect(sent == [3])
}

@MainActor
@Test func sendsAgainAfterTheIntervalElapsed() async throws {
    let debouncer = Debouncer(interval: 0.05)
    var sent: [Int] = []
    debouncer.schedule { sent.append(1) }
    try await Task.sleep(nanoseconds: 120_000_000)
    debouncer.schedule { sent.append(2) }
    try await Task.sleep(nanoseconds: 120_000_000)
    #expect(sent == [1, 2])
}

@MainActor
@Test func cancelPreventsTheSend() async throws {
    let debouncer = Debouncer(interval: 0.05)
    var sent: [Int] = []
    debouncer.schedule { sent.append(1) }
    debouncer.cancel()
    try await Task.sleep(nanoseconds: 120_000_000)
    #expect(sent.isEmpty)
}
