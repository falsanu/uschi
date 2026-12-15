import Foundation

#if os(iOS) && canImport(HomeKit)
import HomeKit

/// The "Uschi" smart plug in Apple Home (issue #48): finds the
/// accessory by name in every home and writes its power state.
/// Needs the HomeKit entitlement and NSHomeKitUsageDescription; the
/// first use shows the system permission prompt.
@MainActor
final class HomeKitPowerSwitch: NSObject, PowerSwitch, HMHomeManagerDelegate {
    private let deviceName: String
    private var manager: HMHomeManager?
    private var homesLoaded: [CheckedContinuation<Void, Never>] = []
    private var loaded = false

    init(deviceName: String = PowerOnModel.deviceName) {
        self.deviceName = deviceName
    }

    func turnOn() async throws {
        let power = try await powerState()
        do {
            try await power.writeValue(true)
        } catch {
            throw PowerSwitchError.writeFailed(error.localizedDescription)
        }
    }

    /// Reads the plug live (not the cached value: it may be stale
    /// after the plug was switched elsewhere).
    func isOn() async throws -> Bool {
        let power = try await powerState()
        try await power.readValue()
        guard let value = power.value else {
            throw PowerSwitchError.noPowerControl(deviceName)
        }
        return (value as? Bool) ?? ((value as? NSNumber)?.boolValue ?? false)
    }

    /// The power-state characteristic of the accessory named deviceName.
    private func powerState() async throws -> HMCharacteristic {
        let manager = await loadedManager()
        guard manager.authorizationStatus.contains(.authorized) else {
            throw PowerSwitchError.notAuthorized
        }
        guard !manager.homes.isEmpty else { throw PowerSwitchError.noHome }
        let accessory = manager.homes
            .flatMap(\.accessories)
            .first { $0.name.compare(deviceName, options: [.caseInsensitive, .diacriticInsensitive]) == .orderedSame }
        guard let accessory else { throw PowerSwitchError.deviceNotFound(deviceName) }
        let power = accessory.services
            .flatMap(\.characteristics)
            .first { $0.characteristicType == HMCharacteristicTypePowerState }
        guard let power else { throw PowerSwitchError.noPowerControl(deviceName) }
        return power
    }

    /// HMHomeManager fills its homes asynchronously; wait for the first
    /// update (which also follows the permission prompt).
    private func loadedManager() async -> HMHomeManager {
        if let manager, loaded { return manager }
        let manager = self.manager ?? HMHomeManager()
        if self.manager == nil {
            self.manager = manager
            manager.delegate = self
        }
        await withCheckedContinuation { continuation in
            if loaded {
                continuation.resume()
            } else {
                homesLoaded.append(continuation)
            }
        }
        return manager
    }

    nonisolated func homeManagerDidUpdateHomes(_ manager: HMHomeManager) {
        Task { @MainActor in self.markLoaded() }
    }

    nonisolated func homeManager(_ manager: HMHomeManager, didUpdate status: HMHomeManagerAuthorizationStatus) {
        // a denied prompt never delivers homes: settle the waiters too
        guard status.contains(.determined) else { return }
        Task { @MainActor in self.markLoaded() }
    }

    private func markLoaded() {
        loaded = true
        let waiting = homesLoaded
        homesLoaded = []
        waiting.forEach { $0.resume() }
    }
}
#endif

/// The platform's power switch: HomeKit on iOS, unsupported elsewhere
/// (HomeKit does not exist for native macOS apps).
@MainActor
func makePowerSwitch() -> PowerSwitch {
    #if os(iOS) && canImport(HomeKit)
    return HomeKitPowerSwitch()
    #else
    return UnsupportedPowerSwitch()
    #endif
}

struct UnsupportedPowerSwitch: PowerSwitch {
    func turnOn() async throws {
        throw PowerSwitchError.unsupported
    }

    func isOn() async throws -> Bool {
        throw PowerSwitchError.unsupported
    }
}
