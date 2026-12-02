import Foundation

/// One module button: the route segment hit on GET /startservice/<route>
/// (lowercase) and the label shown like in the web frontend.
struct ServiceEntry: Identifiable, Hashable {
    let route: String
    let label: String
    var id: String { route }
}

/// The 17 service buttons mirrored from the web UschiConfigurator
/// (decision in issue #41): no SERVICES aliases, lowercase routes.
/// `off` is separate; draw is started from the Zeichnen screen.
let serviceCatalog: [ServiceEntry] = [
    ServiceEntry(route: "hud", label: "HUD"),
    ServiceEntry(route: "hudschool", label: "School"),
    ServiceEntry(route: "soccer", label: "Soccer"),
    ServiceEntry(route: "bvg", label: "BVG"),
    ServiceEntry(route: "fluidd", label: "Fluidd"),
    ServiceEntry(route: "newsticker", label: "News"),
    ServiceEntry(route: "kidsnews", label: "Kids-News"),
    ServiceEntry(route: "wordoftheday", label: "Wort des Tages"),
    ServiceEntry(route: "tasks", label: "Tasks"),
    ServiceEntry(route: "imageslider", label: "Images"),
    ServiceEntry(route: "pixelgifs", label: "GIFs"),
    ServiceEntry(route: "weatherweek", label: "Wetterwoche"),
    ServiceEntry(route: "watchfaces", label: "Uhr"),
    ServiceEntry(route: "screensaver", label: "Screensaver"),
    ServiceEntry(route: "video", label: "Video"),
    ServiceEntry(route: "schimpfolino", label: "Schimpfolino"),
    ServiceEntry(route: "jokeoftheday", label: "Witz des Tages"),
]

/// The off button (stops every service on the Pi).
let offEntry = ServiceEntry(route: "off", label: "Aus")

/// The three text styles the draw module understands (see display draw.ts).
enum DrawFont: String, CaseIterable, Identifiable {
    case f5x8 = "5x8"
    case f6x12 = "6x12"
    case f8x16 = "8x16"
    var id: String { rawValue }
}

enum TextAlign: String, CaseIterable, Identifiable {
    case left
    case center
    case right
    var id: String { rawValue }
}

/// The fixed swatch palette from the web frontend.
let colorSwatches = ["#FFFFFF", "#FF0000", "#00FF00", "#0000FF", "#FFFF00", "#FF00FF", "#00FFFF"]
