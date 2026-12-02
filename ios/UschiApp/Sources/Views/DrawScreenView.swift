import SwiftUI

/// One stroke: matrix points (0..191, 0..127) in the color they were
/// drawn with - like the web canvas, each point keeps its own pen color.
struct Stroke: Identifiable, Equatable {
    let id = UUID()
    let color: String
    var points: [CGPoint]
}

/// Draw screen: a 192x128 surface (touch and Apple Pencil), rendered in
/// the LED look of the web canvas (round 5px strokes at low opacity).
/// Every changed matrix point goes out as a socket.io "data" event.
struct DrawScreenView: View {
    @EnvironmentObject private var settings: SettingsStore
    @Environment(\.uschiClient) private var client
    @StateObject private var socket = DrawSocket()

    @State private var strokes: [Stroke] = []
    @State private var currentStroke: Stroke?
    @State private var penColorHex = "#FF0000"
    @State private var canvasSize: CGSize = .zero
    @State private var moduleError: String?

    var body: some View {
        NavigationStack {
            ZStack {
                UschiTheme.background.ignoresSafeArea()
                ScrollView {
                    VStack(spacing: 12) {
                        connectionStatus

                        panel("Matrix 192 × 128") {
                            drawSurface
                        }

                        panel("Stiftfarbe") {
                            ColorSwatches(selection: $penColorHex)
                        }

                        HStack(spacing: 12) {
                            Button {
                                startDrawModule()
                            } label: {
                                Label("Draw starten", systemImage: "play.fill")
                            }
                            .buttonStyle(AccentButtonStyle())

                            Button(role: .destructive) {
                                clearDrawing()
                            } label: {
                                Label("Zeichnung löschen", systemImage: "eraser")
                            }
                            .buttonStyle(PanelButtonStyle(destructive: true))
                        }
                        .padding(.horizontal, 14)

                        if let moduleError {
                            StatusChip(text: moduleError, state: .warning)
                                .padding(.horizontal, 14)
                        }
                    }
                    .padding(.bottom, 24)
                }
            }
            .navigationTitle("Zeichnen")
            .onAppear { reconnect() }
            .onChange(of: settings.baseURLString) { reconnect() }
        }
    }

    private var connectionStatus: some View {
        HStack(spacing: 8) {
            StatusChip(
                text: "Socket: \(socket.status.label)",
                state: socket.status == .connected ? .success : .warning
            )
            Spacer()
        }
        .padding(.horizontal, 14)
    }

    private var drawSurface: some View {
        GeometryReader { proxy in
            Canvas { context, size in
                context.fill(
                    Path(CGRect(origin: .zero, size: size)),
                    with: .color(.black)
                )
                let scaleX = size.width / CGFloat(DrawGeometry.matrixWidth)
                let scaleY = size.height / CGFloat(DrawGeometry.matrixHeight)
                var allStrokes = strokes
                if let current = currentStroke { allStrokes.append(current) }
                for stroke in allStrokes {
                    render(stroke: stroke, in: &context, scaleX: scaleX, scaleY: scaleY)
                }
            }
            .gesture(
                DragGesture(minimumDistance: 0)
                    .onChanged { value in handleDrag(value.location) }
                    .onEnded { _ in endStroke() }
            )
            .onAppear { canvasSize = proxy.size }
            .onChange(of: proxy.size) { canvasSize = proxy.size }
        }
        .aspectRatio(CGFloat(DrawGeometry.matrixWidth) / CGFloat(DrawGeometry.matrixHeight), contentMode: .fit)
        .clipShape(RoundedRectangle(cornerRadius: 10))
        .overlay(
            RoundedRectangle(cornerRadius: 10)
                .strokeBorder(UschiTheme.panelStroke, lineWidth: 1)
        )
    }

    private func panel(_ title: String, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            PanelTitle(title)
            content()
        }
        .panel()
        .padding(.horizontal, 14)
    }

    private func render(stroke: Stroke, in context: inout GraphicsContext, scaleX: CGFloat, scaleY: CGFloat) {
        guard let color = Color(hex: stroke.color) else { return }
        let scaled = stroke.points.map { CGPoint(x: $0.x * scaleX, y: $0.y * scaleY) }
        guard let first = scaled.first else { return }
        var path = Path()
        path.move(to: first)
        for point in scaled.dropFirst() {
            path.addLine(to: point)
        }
        // the LED look of the web canvas: round cap/join, width 5, alpha 0.1
        context.stroke(
            path,
            with: .color(color.opacity(0.1)),
            style: StrokeStyle(lineWidth: 5 * scaleX, lineCap: .round, lineJoin: .round)
        )
        if stroke.points.count == 1 {
            context.fill(
                Path(ellipseIn: CGRect(
                    x: first.x - 2.5 * scaleX,
                    y: first.y - 2.5 * scaleY,
                    width: 5 * scaleX,
                    height: 5 * scaleY
                )),
                with: .color(color.opacity(0.1))
            )
        }
    }

    private func handleDrag(_ location: CGPoint) {
        guard let matrix = DrawGeometry.matrixPoint(
            x: location.x, y: location.y, in: canvasSize
        ) else {
            endStroke()
            return
        }
        let point = CGPoint(x: matrix.x, y: matrix.y)
        if currentStroke == nil {
            currentStroke = Stroke(color: penColorHex, points: [point])
        }
        if currentStroke?.points.last == point { return }
        currentStroke?.points.append(point)
        socket.sendDrawPoint(x: matrix.x, y: matrix.y, color: penColorHex)
    }

    private func endStroke() {
        guard let stroke = currentStroke else { return }
        strokes.append(stroke)
        currentStroke = nil
    }

    private func reconnect() {
        socket.reconnect(to: settings.baseURL)
    }

    private func startDrawModule() {
        moduleError = nil
        Task {
            do {
                try await client.startService("draw")
            } catch {
                moduleError = "Draw konnte nicht gestartet werden: \(error.localizedDescription)"
            }
        }
    }

    private func clearDrawing() {
        strokes = []
        currentStroke = nil
        moduleError = nil
        Task {
            do {
                try await client.clearDrawing()
            } catch {
                moduleError = "Löschen fehlgeschlagen: \(error.localizedDescription)"
            }
        }
    }
}
