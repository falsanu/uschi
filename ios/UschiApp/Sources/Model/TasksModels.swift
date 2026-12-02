import Foundation

/// Mirrors the TasksData types of Uschi/src/commands/webserver/tasks-store.ts.
/// GET /api/tasks additionally ships `kids` (the chore roster), which the
/// mutation routes do not - so `kids` is optional here.
struct ChoreSet: Codable, Equatable {
    var `required`: [String]
    var optional: [String]

    init(required: [String] = ["", ""], optional: [String] = ["", ""]) {
        self.required = required
        self.optional = optional
    }
}

struct TodoItem: Codable, Equatable, Identifiable {
    var id: Int
    var text: String
    var done: Bool
}

struct BottleDuty: Codable, Equatable {
    var person: String
    var done: Bool
}

struct MonthlyData: Codable, Equatable {
    var bottles: BottleDuty
    var disneyPlus: [String: Bool]
}

struct TasksData: Codable, Equatable {
    var persons: [String]
    var kids: [String]?
    var chores: [String: ChoreSet]
    var todos: [String: [TodoItem]]
    var monthly: MonthlyData
}
