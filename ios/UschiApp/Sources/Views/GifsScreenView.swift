import SwiftUI

/// GIF search (the web's GIF page): a Giphy search term; searching
/// saves it on the Pi and shows the hits as GIF animation on the matrix.
struct GifsScreenView: View {
    @Environment(\.uschiClient) private var client

    @State private var query = ""
    @State private var busy = false
    @State private var shownQuery: String?
    @State private var errorText: String?
    @FocusState private var fieldFocused: Bool

    private let suggestions = ["pixel art", "cats", "space", "rainbow", "fire", "8 bit"]

    private var canSearch: Bool {
        !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !busy
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack {
                        Image(systemName: "magnifyingglass")
                            .foregroundStyle(.secondary)
                        TextField("z. B. pixel art", text: $query)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .submitLabel(.search)
                            .focused($fieldFocused)
                            .onSubmit(search)
                    }
                    Button(action: search) {
                        HStack {
                            Label("Suchen", systemImage: "sparkles")
                                .font(.subheadline.weight(.semibold))
                            if busy {
                                Spacer()
                                ProgressView()
                            }
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(!canSearch)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                } header: {
                    Text("Giphy-Suche")
                } footer: {
                    Text("Zeigt die Treffer als GIF-Animation auf der Matrix. Der Begriff bleibt für das GIFs-Modul gespeichert.")
                }

                Section("Ideen") {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(suggestions, id: \.self) { suggestion in
                                Button(suggestion) {
                                    query = suggestion
                                    search()
                                }
                                .buttonStyle(.bordered)
                                .disabled(busy)
                            }
                        }
                    }
                }

                if let shownQuery {
                    Section {
                        StatusLine(text: "Uschi zeigt jetzt „\(shownQuery)“", color: .green)
                    }
                }
                if let errorText {
                    Section {
                        Label(errorText, systemImage: "exclamationmark.triangle")
                            .foregroundStyle(.red)
                    }
                }
            }
            .navigationTitle("GIF-Suche")
            .task {
                // the last searched term as the starting point, like the web
                if query.isEmpty, let saved = await client.fetchGifQuery() {
                    query = saved
                }
            }
        }
    }

    private func search() {
        guard canSearch else { return }
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        busy = true
        errorText = nil
        shownQuery = nil
        fieldFocused = false
        Task {
            defer { busy = false }
            do {
                try await client.searchGifs(term)
                shownQuery = term
            } catch {
                errorText = "GIF-Suche fehlgeschlagen: \(error.localizedDescription)"
            }
        }
    }
}
