import SwiftUI

/// Todos screen: the personal todo lists - persons dynamic from
/// GET /api/tasks, add, check off, clean up. Split from the chores
/// screen because todos are the everyday tool: they sit above Tasks
/// in the navigation.
struct TodosScreenView: View {
    @ObservedObject var model: TasksViewModel

    var body: some View {
        NavigationStack {
            ZStack {
                UschiTheme.background.ignoresSafeArea()
                switch model.state {
                case .loading:
                    ProgressView("Lade Todos…")
                case .unreachable:
                    ContentUnavailableView(
                        "Todos nicht erreichbar",
                        systemImage: "wifi.exclamationmark",
                        description: Text("Keine Verbindung zum Uschi-Server. Verbindung in den Einstellungen prüfen.")
                    )
                case .loaded:
                    list
                }
            }
            .navigationTitle("Todos")
            .task { await model.load() }
            .refreshable { await model.load() }
        }
    }

    private var list: some View {
        List {
            if let error = model.actionError {
                Section {
                    Label(error, systemImage: "exclamationmark.triangle")
                        .foregroundStyle(UschiTheme.warning)
                        .font(.footnote)
                        .listRowBackground(UschiTheme.panel)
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
                .listRowBackground(UschiTheme.panel)

                ForEach(model.data?.todos[model.todoPerson ?? ""] ?? []) { todo in
                    Button {
                        Task { await model.toggleTodo(todo) }
                    } label: {
                        HStack {
                            Image(systemName: todo.done ? "checkmark.circle.fill" : "circle")
                                .foregroundStyle(todo.done ? UschiTheme.success : Color.secondary)
                            Text(todo.text)
                                .strikethrough(todo.done)
                                .foregroundStyle(todo.done ? Color.secondary : Color.primary)
                            Spacer()
                        }
                    }
                    .buttonStyle(.plain)
                    .listRowBackground(UschiTheme.panel)
                }

                HStack {
                    TextField("Neues Todo…", text: $model.newTodo)
                        .onSubmit { Task { await model.addTodo() } }
                    Button("Hinzufügen") {
                        Task { await model.addTodo() }
                    }
                    .disabled(model.newTodo.trimmingCharacters(in: .whitespaces).isEmpty)
                }
                .listRowBackground(UschiTheme.panel)

                Button("Erledigte aufräumen") {
                    Task { await model.cleanupTodos() }
                }
                .listRowBackground(UschiTheme.panel)
            } header: {
                VStack(alignment: .leading, spacing: 2) {
                    PanelTitle("Todos")
                    Text("Deine eigene Liste – hinzufügen, abhaken, aufräumen")
                        .font(.caption2)
                        .foregroundStyle(.tertiary)
                }
            }
        }
        .scrollContentBackground(.hidden)
        .listRowSpacing(10)
    }
}
