import Foundation

/// POST /message body for showing styled text on the matrix.
/// Shape (see UschiConfigurator.tsx / display draw.ts):
/// {type: "message", data: "...", font: "5x8"|"6x12"|"8x16",
///  align: "left"|"center"|"right", color: "#rrggbb"}
struct MessageBody: Encodable, Equatable {
    var type: String = "message"
    var data: String
    var font: String
    var align: String
    var color: String
}

/// POST /message body for clearing the panel.
/// target "text" wipes only the text, "drawing" only the strokes
/// (display draw.ts treats any other value as "wipe everything").
struct ClearBody: Encodable, Equatable {
    var type: String = "clear"
    var data: String

    static let text = ClearBody(data: "text")
    static let drawing = ClearBody(data: "drawing")
}
