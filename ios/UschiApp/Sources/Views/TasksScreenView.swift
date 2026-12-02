import SwiftUI

/// Tasks screen: the weekly chores per kid and the monthly specials
/// (bottle duty, Disney+). The personal todos live on their own
/// Todos screen; both share the view model and its GET /api/tasks data.
struct TasksScreenView: View {
    @ObservedObject var model: TasksViewModel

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
            ZStack {
                UschiTheme.background.ignoresSafeArea()
                ProgressView("Lade Aufgaben…")
            }
        case .unreachable:
            ZStack {
                UschiTheme.background.ignoresSafeArea()
                ContentUnavailableView(
                    "Aufgaben nicht erreichbar",
                    systemImage: "wifi.exclamationmark",
                    description: Text("Keine Verbindung zum Uschi-Server. Verbindung in den Einstellungen prüfen.")
                )
            }
        case .loaded:
            tasksList
        }
    }

    private var tasksList: some View {
        ZStack {
            UschiTheme.background.ignoresSafeArea()
            List {
                if let error = model.actionError {
                    Section {
                        Label(error, systemImage: "exclamationmark.triangle")
                            .foregroundStyle(UschiTheme.warning)
                            .font(.footnote)
                            .listRowBackground(UschiTheme.panel)
                    }
                }

                choresSection
                monthlySection
            }
            .scrollContentBackground(.hidden)
            .listRowSpacing(10)
        }
    }

    // MARK: - Wochenaufgaben

    private var choresSection: some View {
        Section {
            ForEach(model.kids, id: \.self) { kid in
                choreRow(kid: kid)
                    .listRowBackground(UschiTheme.panel)
            }
            Button("Speichern") {
                Task { await model.saveChores() }
            }
            .listRowBackground(UschiTheme.panel)
            Button("Neue Woche (Aufgaben leeren)", role: .destructive) {
                Task { await model.newWeek() }
            }
            .listRowBackground(UschiTheme.panel)
        } header: {
            VStack(alignment: .leading, spacing: 2) {
                PanelTitle("Wochenaufgaben")
                Text("2 Pflicht- und 2 freiwillige Aufgaben pro Kind")
                    .font(.caption2)
                    .foregroundStyle(.tertiary)
            }
        }
    }

    @ViewBuilder
    private func choreRow(kid: String) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(kid).font(.headline)
            // the four fields per kid, stacked: the two required ones
            // carry a subtle lime bar, the optional ones a gray one
            VStack(alignment: .leading, spacing: 8) {
                ForEach(0..<2, id: \.self) { index in
                    choreField(kid: kid, kind: "Pflicht", index: index, required: true)
                }
                ForEach(0..<2, id: \.self) { index in
                    choreField(kid: kid, kind: "Freiwillig", index: index, required: false)
                }
            }
        }
    }

    private func choreField(kid: String, kind: String, index: Int, required: Bool) -> some View {
        HStack(spacing: 8) {
            Capsule()
                .fill(required ? UschiTheme.accent : Color.secondary.opacity(0.35))
                .frame(width: 3, height: 26)
            TextField("\(kind) \(index + 1)", text: choreBinding(kid: kid, kind: kind, index: index))
                .textFieldStyle(.roundedBorder)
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
                    .listRowBackground(UschiTheme.panel)
                disneyPlusRow(monthly)
                    .listRowBackground(UschiTheme.panel)
                Button("Neuer Monat (Haken zurücksetzen)", role: .destructive) {
                    Task { await model.newMonth() }
                }
                .listRowBackground(UschiTheme.panel)
            }
        } header: {
            PanelTitle("Monatliches")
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
        VStack(alignment: .leading, spacing: 12) {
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
}
