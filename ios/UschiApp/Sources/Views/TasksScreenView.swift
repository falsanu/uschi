import SwiftUI

/// Tasks screen: full parity with the web TasksPanel - weekly chores per
/// kid, monthly specials (bottles, Disney+), and personal todos, all
/// against the dynamic person roster from GET /api/tasks.
struct TasksScreenView: View {
    @StateObject private var model: TasksViewModel

    init(client: UschiClient) {
        _model = StateObject(wrappedValue: TasksViewModel(client: client))
    }

    var body: some View {
        NavigationStack {
            content
                .navigationTitle("Tasks")
                .task { await model.load() }
                .refreshable { await model.load() }
        }
    }

    @ViewBuilder
    private var content: some View {
        switch model.state {
        case .loading:
            ProgressView("Lade Aufgaben…")
        case .unreachable:
            ContentUnavailableView(
                "Aufgaben nicht erreichbar",
                systemImage: "wifi.exclamationmark",
                description: Text("Keine Verbindung zum Uschi-Server. Verbindung in den Einstellungen prüfen.")
            )
        case .loaded:
            tasksList
        }
    }

    private var tasksList: some View {
        List {
            if let error = model.actionError {
                Section {
                    Label(error, systemImage: "exclamationmark.triangle")
                        .foregroundStyle(.red)
                        .font(.footnote)
                }
            }

            choresSection
            monthlySection
            todosSection
        }
    }

    // MARK: - Wochenaufgaben

    private var choresSection: some View {
        Section {
            ForEach(model.kids, id: \.self) { kid in
                choreRow(kid: kid)
            }
            Button("Speichern") {
                Task { await model.saveChores() }
            }
            Button("Neue Woche (Aufgaben leeren)", role: .destructive) {
                Task { await model.newWeek() }
            }
        } header: {
            Text("Wochenaufgaben")
        } footer: {
            Text("2 Pflicht- und 2 freiwillige Aufgaben pro Kind")
        }
    }

    @ViewBuilder
    private func choreRow(kid: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(kid).font(.headline)
            ForEach(Array(["Pflicht", "Freiwillig"].enumerated()), id: \.offset) { pair in
                let kind = pair.element
                HStack(spacing: 8) {
                    ForEach(0..<2, id: \.self) { index in
                        TextField("\(kind) \(index + 1)", text: choreBinding(kid: kid, kind: kind, index: index))
                            .textFieldStyle(.roundedBorder)
                    }
                }
            }
        }
    }

    private func choreBinding(kid: String, kind: String, index: Int) -> Binding<String> {
        Binding(
            get: {
                let set = model.choresForm[kid] ?? ChoreSet()
                let values = kind == "Pflicht" ? set.required : set.optional
                return index < values.count ? values[index] : ""
            },
            set: { value in
                var set = model.choresForm[kid] ?? ChoreSet()
                if kind == "Pflicht" {
                    while set.required.count <= index { set.required.append("") }
                    set.required[index] = value
                } else {
                    while set.optional.count <= index { set.optional.append("") }
                    set.optional[index] = value
                }
                model.choresForm[kid] = set
            }
        )
    }

    // MARK: - Monatliches

    @ViewBuilder
    private var monthlySection: some View {
        Section {
            if let monthly = model.data?.monthly {
                bottlesRow(monthly)
                disneyPlusRow(monthly)
                Button("Neuer Monat (Haken zurücksetzen)", role: .destructive) {
                    Task { await model.newMonth() }
                }
            }
        } header: {
            Text("Monatliches")
        }
    }

    @ViewBuilder
    private func bottlesRow(_ monthly: MonthlyData) -> some View {
        HStack {
            Text("Flaschen wegbringen")
            Spacer()
            Menu {
                Button("— noch offen —") {
                    saveMonthly(bottlesPerson: "", done: monthly.bottles.done)
                }
                ForEach(model.data?.persons ?? [], id: \.self) { person in
                    Button(person) {
                        saveMonthly(bottlesPerson: person, done: monthly.bottles.done)
                    }
                }
            } label: {
                Text(monthly.bottles.person.isEmpty ? "— noch offen —" : monthly.bottles.person)
                    .foregroundStyle(monthly.bottles.person.isEmpty ? Color.secondary : Color.primary)
            }
        }
        Toggle("erledigt", isOn: Binding(
            get: { monthly.bottles.done },
            set: { saveMonthly(bottlesPerson: monthly.bottles.person, done: $0) }
        ))
    }

    @ViewBuilder
    private func disneyPlusRow(_ monthly: MonthlyData) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Disney+ bezahlt").font(.headline)
            ForEach(model.kids, id: \.self) { kid in
                Toggle(kid, isOn: Binding(
                    get: { monthly.disneyPlus[kid] ?? false },
                    set: { saveMonthly(disneyPlus: kid, value: $0) }
                ))
            }
        }
    }

    private func saveMonthly(bottlesPerson: String? = nil, done: Bool? = nil,
                             disneyPlus: String? = nil, value: Bool? = nil) {
        guard let current = model.data?.monthly else { return }
        let monthly = MonthlyData(
            bottles: BottleDuty(
                person: bottlesPerson ?? current.bottles.person,
                done: done ?? current.bottles.done
            ),
            disneyPlus: {
                var updated = current.disneyPlus
                if let disneyPlus, let value { updated[disneyPlus] = value }
                return updated
            }()
        )
        Task { await model.saveMonthly(monthly) }
    }

    // MARK: - Todos

    private var todosSection: some View {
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
            Text("Todos")
        } footer: {
            Text("Deine eigene Liste – hinzufügen, abhaken, aufräumen")
        }
    }
}
