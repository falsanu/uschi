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
            ProgressView("Lade Aufgaben…")
        case .unreachable:
            ContentUnavailableView(
                "Aufgaben nicht erreichbar",
                systemImage: "wifi.exclamationmark",
                description: Text("Keine Verbindung zum Uschi-Server. Ist Uschi aus, lässt sie sich auf der Startseite einschalten.")
            )
        case .loaded:
            form
        }
    }

    private var form: some View {
        Form {
            if let error = model.actionError {
                Section {
                    Label(error, systemImage: "exclamationmark.triangle")
                        .foregroundStyle(.red)
                }
            }

            ForEach(model.kids, id: \.self) { kid in
                Section {
                    ForEach(0..<2, id: \.self) { index in
                        choreField(kid: kid, kind: "Pflicht", index: index, required: true)
                    }
                    ForEach(0..<2, id: \.self) { index in
                        choreField(kid: kid, kind: "Freiwillig", index: index, required: false)
                    }
                } header: {
                    Text("Wochenaufgaben · \(kid)")
                } footer: {
                    if kid == model.kids.first {
                        Text("2 Pflicht- und 2 freiwillige Aufgaben pro Kind.")
                    }
                }
            }

            Section {
                Button {
                    Task { await model.saveChores() }
                } label: {
                    Text("Speichern")
                        .font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)

                Button("Neue Woche (Aufgaben leeren)", role: .destructive) {
                    Task { await model.newWeek() }
                }
            }

            if let monthly = model.data?.monthly {
                Section {
                    bottlesRow(monthly)
                    Toggle("erledigt", isOn: Binding(
                        get: { monthly.bottles.done },
                        set: { saveMonthly(bottlesPerson: monthly.bottles.person, done: $0) }
                    ))
                    disneyPlusRows(monthly)
                    Button("Neuer Monat (Haken zurücksetzen)", role: .destructive) {
                        Task { await model.newMonth() }
                    }
                } header: {
                    Text("Monatliches")
                }
            }
        }
    }

    private func choreField(kid: String, kind: String, index: Int, required: Bool) -> some View {
        // the required fields carry a subtle accent bar (user decision),
        // the optional ones a neutral one
        HStack(spacing: 8) {
            Capsule()
                .fill(required ? Color.accentColor : Color.secondary.opacity(0.35))
                .frame(width: 3, height: 26)
            TextField("\(kind) \(index + 1)", text: choreBinding(kid: kid, kind: kind, index: index))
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

    /// Narrow-inspector rule: secondary caption above a full-width
    /// primary value with a trailing secondary menu chevron.
    private func bottlesRow(_ monthly: MonthlyData) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text("Flaschen wegbringen")
                .font(.caption)
                .foregroundStyle(.secondary)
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
                HStack {
                    Text(monthly.bottles.person.isEmpty ? "— noch offen —" : monthly.bottles.person)
                        .font(.callout)
                        .foregroundStyle(.primary)
                    Spacer()
                    Image(systemName: "chevron.up.chevron.down")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            .accessibilityLabel("Flaschen wegbringen, Person")
            .accessibilityValue(monthly.bottles.person.isEmpty ? "noch offen" : monthly.bottles.person)
        }
    }

    private func disneyPlusRows(_ monthly: MonthlyData) -> some View {
        ForEach(model.kids, id: \.self) { kid in
            Toggle(kid, isOn: Binding(
                get: { monthly.disneyPlus[kid] ?? false },
                set: { saveMonthly(disneyPlus: kid, value: $0) }
            ))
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
