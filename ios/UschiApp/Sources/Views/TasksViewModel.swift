import Foundation
import Observation

/// View model behind the tasks screen: full interaction parity with the
/// web TasksPanel - persons are always loaded dynamically from
/// GET /api/tasks, every mutation reloads the data like the web does.
@MainActor
final class TasksViewModel: ObservableObject {
    enum LoadState {
        case loading
        case loaded
        case unreachable
    }

    @Published private(set) var state: LoadState = .loading
    @Published private(set) var data: TasksData?
    @Published var choresForm: [String: ChoreSet] = [:]
    /// The person of the todo list; remembered across launches, so the
    /// screen opens on the last chosen person.
    @Published var todoPerson: String? = UserDefaults.standard.string(forKey: TasksViewModel.todoPersonKey) {
        didSet { UserDefaults.standard.set(todoPerson, forKey: Self.todoPersonKey) }
    }
    static let todoPersonKey = "todoPerson"
    @Published var newTodo = ""
    @Published var actionError: String?

    private let client: UschiClient

    init(client: UschiClient) {
        self.client = client
    }

    /// The chore roster for the weekly form (GET adds kids; mutations
    /// do not - fall back to the chores keys then).
    var kids: [String] {
        data?.kids ?? Array((data?.chores ?? [:]).keys).sorted()
    }

    func load() async {
        do {
            let tasks = try await client.fetchTasks()
            data = tasks
            migrateChoresForm(for: tasks)
            if todoPerson == nil || !tasks.persons.contains(todoPerson ?? "") {
                todoPerson = tasks.persons.first
            }
            state = .loaded
        } catch {
            if data == nil {
                state = .unreachable
            } else {
                actionError = "Aktualisieren fehlgeschlagen: \(error.localizedDescription)"
            }
        }
    }

    func saveChores() async {
        await mutate("Speichern fehlgeschlagen") { try await self.client.saveChores(self.choresForm) }
    }

    /// "Neue Woche": clears the chore texts on the Pi and locally.
    func newWeek() async {
        choresForm = kids.reduce(into: [:]) { form, kid in
            form[kid] = ChoreSet()
        }
        await mutate("Neue Woche fehlgeschlagen") { try await self.client.newWeek() }
    }

    func addTodo() async {
        guard let person = todoPerson, !newTodo.trimmingCharacters(in: .whitespaces).isEmpty
        else { return }
        await mutate("Todo konnte nicht angelegt werden") {
            try await self.client.addTodo(person: person, text: self.newTodo)
        }
        if actionError == nil { newTodo = "" }
    }

    func toggleTodo(_ todo: TodoItem) async {
        guard let person = todoPerson else { return }
        await mutate("Todo konnte nicht aktualisiert werden") {
            try await self.client.toggleTodo(person: person, id: todo.id)
        }
    }

    func cleanupTodos() async {
        guard let person = todoPerson else { return }
        await mutate("Aufräumen fehlgeschlagen") {
            try await self.client.cleanupTodos(person: person)
        }
    }

    /// Saves the whole monthly block; the web sends the same shape.
    func saveMonthly(_ monthly: MonthlyData) async {
        await mutate("Speichern fehlgeschlagen") {
            try await self.client.saveMonthly(monthly)
        }
    }

    func newMonth() async {
        await mutate("Neuer Monat fehlgeschlagen") { try await self.client.newMonth() }
    }

    private func mutate(_ context: String, _ action: () async throws -> Void) async {
        actionError = nil
        do {
            try await action()
            await load()
        } catch {
            actionError = "\(context): \(error.localizedDescription)"
        }
    }

    /// Keeps local edits while the server data has not diverged: an
    /// untouched kid keeps its previous form, a fresh kid starts from
    /// the server's chores (like the web panel's choreForm state).
    private func migrateChoresForm(for tasks: TasksData) {
        var next: [String: ChoreSet] = [:]
        for kid in kids {
            next[kid] = choresForm[kid] ?? tasks.chores[kid] ?? ChoreSet()
        }
        choresForm = next
    }
}
