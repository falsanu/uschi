import Testing
import CoreGraphics
// shared tests compile into both app modules (issue #49)
#if os(iOS)
@testable import UschiApp
#else
@testable import UschiMenuBar
#endif

/// The draw surface always maps to the 192x128 matrix, whatever pixel
/// size the canvas is displayed at; out-of-bounds touches are dropped
/// (the display module skips those, it never clamps).
private func expect(_ point: (x: Int, y: Int)?, at x: Int, _ y: Int) {
    #expect(point?.x == x)
    #expect(point?.y == y)
}

@Test func mapsProportionalCoordinates() {
    // a canvas displayed at 384x256 (2x)
    let size = CGSize(width: 384, height: 256)
    expect(DrawGeometry.matrixPoint(x: 0, y: 0, in: size), at: 0, 0)
    expect(DrawGeometry.matrixPoint(x: 383.9, y: 255.9, in: size), at: 191, 127)
    expect(DrawGeometry.matrixPoint(x: 100, y: 60, in: size), at: 50, 30)
    expect(DrawGeometry.matrixPoint(x: 0.9, y: 0.9, in: size), at: 0, 0)
}

@Test func mapsAtNativeMatrixSize() {
    let size = CGSize(width: 192, height: 128)
    expect(DrawGeometry.matrixPoint(x: 191.5, y: 127.5, in: size), at: 191, 127)
    expect(DrawGeometry.matrixPoint(x: 96, y: 64, in: size), at: 96, 64)
}

@Test func dropsOutOfBoundsPoints() {
    let size = CGSize(width: 384, height: 256)
    #expect(DrawGeometry.matrixPoint(x: -1, y: 10, in: size) == nil)
    #expect(DrawGeometry.matrixPoint(x: 10, y: -1, in: size) == nil)
    #expect(DrawGeometry.matrixPoint(x: 384, y: 10, in: size) == nil)
    #expect(DrawGeometry.matrixPoint(x: 10, y: 256, in: size) == nil)
    #expect(DrawGeometry.matrixPoint(x: 10, y: 10, in: .zero) == nil)
}

@Test func matrixConstantsMatchTheDisplayModule() {
    #expect(DrawGeometry.matrixWidth == 192)
    #expect(DrawGeometry.matrixHeight == 128)
}
