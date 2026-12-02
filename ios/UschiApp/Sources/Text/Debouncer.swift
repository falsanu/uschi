import Foundation

/// Debounces like the web frontend: while values keep changing, the send
/// is postponed; 500 ms after the last change exactly one action runs
/// (with the then-current value captured by the caller's closure).
@MainActor
final class Debouncer {
    private let interval: TimeInterval
    private var task: Task<Void, Never>?

    init(interval: TimeInterval = 0.5) {
        self.interval = interval
    }

    /// Schedules an action; a later schedule() call replaces it.
    func schedule(_ action: @escaping () -> Void) {
        task?.cancel()
        task = Task { [weak self] in
            guard let self else { return }
            try? await Task.sleep(nanoseconds: UInt64(self.interval * 1_000_000_000))
            guard !Task.isCancelled else { return }
            action()
        }
    }

    func cancel() {
        task?.cancel()
        task = nil
    }
}
