import Foundation
import CoreGraphics

/// Maps a touch/pencil position on the (scaled) drawing surface to an
/// integer pixel of the 192x128 matrix. Out-of-bounds positions return
/// nil - the display module skips those anyway (never clamps).
enum DrawGeometry {
    static let matrixWidth = 192
    static let matrixHeight = 128

    static func matrixPoint(x: CGFloat, y: CGFloat, in size: CGSize) -> (x: Int, y: Int)? {
        guard size.width > 0, size.height > 0 else { return nil }
        let mx = Int((x / size.width * CGFloat(matrixWidth)).rounded(.down))
        let my = Int((y / size.height * CGFloat(matrixHeight)).rounded(.down))
        guard mx >= 0, mx < matrixWidth, my >= 0, my < matrixHeight else { return nil }
        return (mx, my)
    }
}
