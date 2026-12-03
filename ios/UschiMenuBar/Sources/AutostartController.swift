import Foundation
import ServiceManagement
import SwiftUI

/// Seam over `SMAppService` so the toggle logic is testable without
/// touching the real login-item database of the Mac.
protocol LoginItemService {
    func register() throws
    func unregister() throws
    var status: SMAppService.Status { get }
}

/// The real backend: `SMAppService.mainApp` ("Beim Anmelden starten"
/// in System Settings > General > Login Items).
struct MainAppLoginItem: LoginItemService {
    private let service = SMAppService.mainApp

    func register() throws { try service.register() }
    func unregister() throws { try service.unregister() }
    var status: SMAppService.Status { service.status }
}

/// The "Beim Anmelden starten" toggle: registers/unregisters the app
/// as a login item and keeps the switch in sync with the system - also
/// when a call fails (the system state wins, the error is surfaced).
@MainActor
final class AutostartController: ObservableObject {
    @Published private(set) var isOn: Bool
    @Published private(set) var errorText: String?

    private let service: LoginItemService

    init(service: LoginItemService = MainAppLoginItem()) {
        self.service = service
        self.isOn = (service.status == .enabled)
    }

    func setOn(_ on: Bool) {
        do {
            if on {
                try service.register()
            } else {
                try service.unregister()
            }
            isOn = on
            errorText = nil
        } catch {
            isOn = (service.status == .enabled)
            errorText = error.localizedDescription
        }
    }

    /// Toggle binding for the menu.
    var isOnBinding: Binding<Bool> {
        Binding(
            get: { self.isOn },
            set: { self.setOn($0) }
        )
    }
}
