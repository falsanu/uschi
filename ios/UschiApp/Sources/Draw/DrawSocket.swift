import Foundation
import SocketIO

enum SocketConnectionStatus: Equatable {
    case disconnected
    case connecting
    case connected

    var label: String {
        switch self {
        case .disconnected: return "Nicht verbunden"
        case .connecting: return "Verbinde…"
        case .connected: return "Verbunden"
        }
    }
}

/// Socket.IO wrapper for the draw screen: connects to the Pi's webserver
/// and emits "data" events shaped exactly like the web frontend's
/// Canvas.tsx: {type: "draw", data: {x, y}, color: "#rrggbb"}.
final class DrawSocket: ObservableObject {
    @Published private(set) var status: SocketConnectionStatus = .disconnected

    private var manager: SocketManager?
    private var socket: SocketIOClient?

    /// Tears down any previous connection and connects to the given
    /// base URL (the socket.io server shares the webserver's port).
    func reconnect(to base: URL) {
        disconnect()
        let manager = SocketManager(socketURL: base, config: [.log(false), .compress])
        let socket = manager.socket(forNamespace: "/")
        socket.on(clientEvent: .statusChange) { [weak self] data, _ in
            guard let self, let status = data.first as? SocketIOStatus else { return }
            DispatchQueue.main.async { self.apply(status) }
        }
        self.manager = manager
        self.socket = socket
        status = .connecting
        socket.connect()
    }

    func disconnect() {
        socket?.disconnect()
        socket = nil
        manager = nil
        status = .disconnected
    }

    /// Sends one matrix point in the current pen color.
    func sendDrawPoint(x: Int, y: Int, color: String) {
        socket?.emit("data", ["type": "draw", "data": ["x": x, "y": y], "color": color])
    }

    private func apply(_ status: SocketIOStatus) {
        switch status {
        case .connected: self.status = .connected
        case .connecting: self.status = .connecting
        default: self.status = .disconnected
        }
    }
}
