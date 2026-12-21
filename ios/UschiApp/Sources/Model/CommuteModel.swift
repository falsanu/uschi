import Foundation

/// Shared state of the commute screen (iOS) and the „Weg“ section of
/// the menu bar (#110): the search as you type, the on-demand ride, the
/// last destinations and one destination per family member.
@MainActor
final class CommuteModel: ObservableObject {
    @Published var query = "" {
        didSet { scheduleSearch() }
    }
    @Published private(set) var results: [CommuteTarget] = []
    @Published private(set) var searching = false
    @Published private(set) var state: CommuteState?
    @Published private(set) var errorText: String?
    @Published private(set) var busy = false

    let client: UschiClient
    private var searchTask: Task<Void, Never>?

    init(client: UschiClient) {
        self.client = client
    }

    var persons: [String] { state?.persons ?? [] }
    var recent: [CommuteTarget] { state?.recent ?? [] }
    var onDemand: CommuteTarget? { state?.onDemand }

    func person(_ name: String) -> CommutePerson? { state?.people[name] }

    func load() async {
        do {
            state = try await client.fetchCommute()
            errorText = nil
        } catch {
            errorText = error.localizedDescription
        }
    }

    /// Debounced: searches 300 ms after the last keystroke, from two characters on.
    private func scheduleSearch() {
        searchTask?.cancel()
        let text = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard text.count >= 2 else {
            results = []
            return
        }
        searchTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 300_000_000)
            guard !Task.isCancelled, let self else { return }
            self.searching = true
            defer { self.searching = false }
            do {
                let found = try await self.client.searchCommuteTargets(text)
                guard !Task.isCancelled else { return }
                self.results = found
                self.errorText = nil
            } catch {
                self.errorText = error.localizedDescription
            }
        }
    }

    func clearSearch() {
        searchTask?.cancel()
        query = ""
        results = []
    }

    /// Shows the ride there at once; it stays until something else is chosen.
    func go(_ target: CommuteTarget) async {
        busy = true
        defer { busy = false }
        do {
            state = try await client.goCommute(target)
            clearSearch()
            errorText = nil
        } catch {
            errorText = error.localizedDescription
        }
    }

    func setPerson(_ name: String, target: CommuteTarget?, school: Bool) async {
        do {
            state = try await client.setCommutePerson(name, target: target, school: school)
            clearSearch()
            errorText = nil
        } catch {
            errorText = error.localizedDescription
        }
    }

    func show(_ person: String) async {
        do {
            try await client.startService(commuteRoute(for: person))
            errorText = nil
        } catch {
            errorText = error.localizedDescription
        }
    }
}
