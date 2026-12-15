import SwiftUI

/// Todos screen: the personal todo lists - persons dynamic from
/// GET /api/tasks, add, check off, clean up. Split from the chores
/// screen because todos are the everyday tool: they sit above Tasks
/// in the navigation.
struct TodosScreenView: View {
    @ObservedObject var model: TasksViewModel

    var body: some View {
        NavigationStack {
            content
                .navigationTitle("ToDos")
                .task { await model.load() }
                .refreshable { await model.load() }
        }
    }

    @ViewBuilder
    private var content: some View {
        switch model.state {
        case .loading:
            ProgressView("Lade Todos…")
        case .unreachable:
            ContentUnavailableView(
                "Todos nicht erreichbar",
                systemImage: "wifi.exclamationmark",
                description: Text("Keine Verbindung zum Uschi-Server. Ist Uschi aus, lässt sie sich auf der Startseite einschalten.")
            )
        case .loaded:
            list
        }
    }

    private var list: some View {
        List {
            if let error = model.actionError {
                Section {
                    Label(error, systemImage: "exclamationmark.triangle")
                        .foregroundStyle(.red)
                }
            }

            Section {
                Picker("Person", selection: Binding(
                    get: { model.todoPerson ?? "" },
                    set: { model.todoPerson = $0 }
                )) {
                    ForEach(model.data?.persons ?? [], id: \.self) { person in
                        Text(person).tag(person)
                    }
                }
                .pickerStyle(.menu)

                ForEach(model.data?.todos[model.todoPerson ?? ""] ?? []) { todo in
                    Button {
                        Task { await model.toggleTodo(todo) }
                    } label: {
                        HStack {
                            Image(systemName: todo.done ? "checkmark.circle.fill" : "circle")
                                .foregroundStyle(todo.done ? Color.green : Color.secondary)
                            Text(todo.text)
                                .strikethrough(todo.done)
                                .foregroundStyle(todo.done ? Color.secondary : Color.primary)
                            Spacer()
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(todo.text)
                    .accessibilityValue(todo.done ? "erledigt" : "offen")
                }

                HStack {
                    TextField("Neues Todo…", text: $model.newTodo)
                        .onSubmit { Task { await model.addTodo() } }
                    Button("Hinzufügen") {
                        Task { await model.addTodo() }
                    }
                    .disabled(model.newTodo.trimmingCharacters(in: .whitespaces).isEmpty)
                }

                Button("Erledigte aufräumen") {
                    Task { await model.cleanupTodos() }
                }
            } header: {
                Text("ToDos")
            } footer: {
                Text("Deine eigene Liste – hinzufügen, abhaken, aufräumen.")
            }
        }
    }
}
