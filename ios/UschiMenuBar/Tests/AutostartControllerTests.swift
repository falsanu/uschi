import Testing
import Foundation
import ServiceManagement
@testable import UschiMenuBar

/// Mock of the SMAppService seam: records the calls, can fail them.
private final class MockLoginItem: LoginItemService {
    var status: SMAppService.Status = .notRegistered
    var calls: [Bool] = []
    var error: Error?

    func register() throws {
        calls.append(true)
        if let error { throw error }
        status = .enabled
    }

    func unregister() throws {
        calls.append(false)
        if let error { throw error }
        status = .notRegistered
    }
}

@MainActor
@Test func toggleReflectsTheSystemStateAtLaunch() {
    let on = MockLoginItem()
    on.status = .enabled
    #expect(AutostartController(service: on).isOn == true)
    #expect(AutostartController(service: MockLoginItem()).isOn == false)
}

@MainActor
@Test func turningItOnRegistersTheLoginItem() {
    let item = MockLoginItem()
    let controller = AutostartController(service: item)

    controller.setOn(true)

    #expect(controller.isOn == true)
    #expect(item.calls == [true])
    #expect(controller.errorText == nil)
}

@MainActor
@Test func turningItOffUnregistersTheLoginItem() {
    let item = MockLoginItem()
    item.status = .enabled
    let controller = AutostartController(service: item)

    controller.setOn(false)

    #expect(controller.isOn == false)
    #expect(item.calls == [false])
}

@MainActor
@Test func failedRegisterKeepsTheSystemState() {
    let item = MockLoginItem()
    item.error = APIError.badResponse
    let controller = AutostartController(service: item)

    controller.setOn(true)

    #expect(controller.isOn == false)
    #expect(item.calls == [true])
    #expect(controller.errorText == APIError.badResponse.localizedDescription)
}
