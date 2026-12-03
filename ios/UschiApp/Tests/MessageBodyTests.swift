import Testing
import Foundation
// shared tests compile into both app modules (issue #49)
#if os(iOS)
@testable import UschiApp
#else
@testable import UschiMenuBar
#endif

/// Pins down the exact JSON shapes POSTed to /message: the display's
/// draw.ts only accepts specific type/font/align/color values.
@Test func messageBodyEncodesToWebShape() throws {
    let body = MessageBody(data: "Hallo Uschi", font: "6x12", align: "center", color: "#FF0000")
    let data = try JSONEncoder().encode(body)
    let json = try #require(
        try JSONSerialization.jsonObject(with: data) as? [String: String]
    )
    #expect(json.count == 5)
    #expect(json["type"] == "message")
    #expect(json["data"] == "Hallo Uschi")
    #expect(json["font"] == "6x12")
    #expect(json["align"] == "center")
    #expect(json["color"] == "#FF0000")
}

@Test func messageBodyCoversAllFontsAndAligns() throws {
    let fonts = Set(DrawFont.allCases.map(\.rawValue))
    #expect(fonts == ["5x8", "6x12", "8x16"])
    let aligns = Set(TextAlign.allCases.map(\.rawValue))
    #expect(aligns == ["left", "center", "right"])
}

@Test func clearBodyTargetsTextOrDrawingOnly() throws {
    for (target, expected) in [(ClearBody.text, "text"), (ClearBody.drawing, "drawing")] {
        let data = try JSONEncoder().encode(target)
        let json = try #require(
            try JSONSerialization.jsonObject(with: data) as? [String: String]
        )
        #expect(json == ["type": "clear", "data": expected])
    }
}
