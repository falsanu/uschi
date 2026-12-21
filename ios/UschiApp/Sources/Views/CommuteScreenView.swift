import SwiftUI

/// Commute screen (#110): search a destination and Uschi shows the ride
/// from home at once (it stays until something else is chosen); below,
/// one destination per family member, each its own view, optionally in
/// the School HUD. Grouped list like the Video screen.
struct CommuteScreenView: View {
    @ObservedObject var model: CommuteModel
    /// The family member whose destination the search sets; nil = ride on demand.
    @State private var editing: String?

    var body: some View {
        NavigationStack {
            List {
                searchSection
                if editing == nil && !model.recent.isEmpty { recentSection }
                familySection
            }
            .navigationTitle("Weg")
            .task { await model.load() }
            .refreshable { await model.load() }
        }
    }

    private var searchSection: some View {
        Section {
            HStack {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField(editing.map { "Ziel von \($0)" } ?? "Wohin? z. B. Alexanderplatz", text: $model.query)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.go)
                    .onSubmit { if let first = model.results.first { pick(first) } }
                if model.searching || model.busy { ProgressView() }
            }
            ForEach(model.results, id: \.identity) { target in
                Button {
                    pick(target)
                } label: {
                    Label(target.shortName, systemImage: target.icon)
                        .lineLimit(1)
                }
            }
            if let error = model.errorText {
                Label(error, systemImage: "exclamationmark.triangle")
                    .foregroundStyle(.red)
            }
        } header: {
            if let editing {
                HStack {
                    Text("Ziel für \(editing)")
                    Spacer()
                    Button("Abbrechen") {
                        self.editing = nil
                        model.clearSearch()
                    }
                    .font(.caption)
                }
            } else {
                Text("Fahrt anzeigen")
            }
        } footer: {
            if editing == nil {
                if let current = model.onDemand {
                    Text("Gerade: \(current.shortName). Uschi bleibt bei der Fahrt, bis du etwas anderes wählst.")
                } else {
                    Text("Haltestelle, Adresse oder Ort. Uschi zeigt sofort die Fahrt von zu Hause dorthin.")
                }
            }
        }
    }

    private var recentSection: some View {
        Section("Zuletzt") {
            ForEach(model.recent, id: \.identity) { target in
                Button {
                    Task { await model.go(target) }
                } label: {
                    Label(target.shortName, systemImage: "clock.arrow.circlepath")
                        .lineLimit(1)
                }
                .disabled(model.busy)
            }
        }
    }

    private var familySection: some View {
        Section {
            ForEach(model.persons, id: \.self) { name in
                personRow(name)
            }
        } header: {
            Text("Familie")
        } footer: {
            Text("Pro Person ein festes Ziel. Jede Person mit Ziel hat ihre eigene Ansicht.")
        }
    }

    @ViewBuilder
    private func personRow(_ name: String) -> some View {
        let person = model.person(name)
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(name).font(.headline)
                    Text(person?.target.shortName ?? "kein Ziel")
                        .font(.subheadline)
                        .foregroundStyle(person == nil ? .secondary : .primary)
                        .lineLimit(1)
                }
                Spacer()
                if person != nil {
                    Button("Anzeigen") { Task { await model.show(name) } }
                        .buttonStyle(.borderedProminent)
                }
                Button(person == nil ? "Ziel" : "Ändern") {
                    editing = name
                    model.clearSearch()
                }
                .buttonStyle(.bordered)
            }
            if let person {
                Toggle("im School-HUD", isOn: Binding(
                    get: { person.school },
                    set: { school in Task { await model.setPerson(name, target: person.target, school: school) } }
                ))
            }
        }
        .swipeActions {
            if let person {
                Button(role: .destructive) {
                    Task { await model.setPerson(name, target: nil, school: person.school) }
                } label: {
                    Label("Ziel löschen", systemImage: "trash")
                }
            }
        }
    }

    private func pick(_ target: CommuteTarget) {
        if let name = editing {
            let school = model.person(name)?.school ?? false
            editing = nil
            Task { await model.setPerson(name, target: target, school: school) }
        } else {
            Task { await model.go(target) }
        }
    }
}
