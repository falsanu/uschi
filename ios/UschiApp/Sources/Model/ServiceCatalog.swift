import Foundation

/// One module button: the route segment hit on GET /startservice/<route>
/// (lowercase), the label shown like in the web frontend, and the SF
/// Symbol on the button tile.
struct ServiceEntry: Identifiable, Hashable {
    let route: String
    let label: String
    var icon: String = "square.grid.2x2"
    var id: String { route }
}

/// The 24 service buttons mirrored from the web UschiConfigurator
/// (decision in issue #41, no SERVICES aliases, lowercase routes; the
/// status module joined with #44, spotify with #30, washing with #56,
/// unifi + unifidetail with #29/#65, lava + campfire with #68 - all
/// mirrored here too).
/// `off` is separate; draw is started from the Zeichnen screen.
let serviceCatalog: [ServiceEntry] = [
    ServiceEntry(route: "hud", label: "HUD", icon: "gauge.with.dots.needle.bottom.50percent"),
    ServiceEntry(route: "hudschool", label: "School", icon: "book"),
    ServiceEntry(route: "untis", label: "Stundenplan", icon: "calendar.badge.clock"),
    ServiceEntry(route: "soccer", label: "Soccer", icon: "sportscourt"),
    ServiceEntry(route: "bvg", label: "BVG", icon: "bus.doubledecker"),
    ServiceEntry(route: "fluidd", label: "Fluidd", icon: "printer"),
    ServiceEntry(route: "spotify", label: "Spotify", icon: "music.note"),
    ServiceEntry(route: "washing", label: "Waschmaschine", icon: "washer"),
    ServiceEntry(route: "unifi", label: "Netz", icon: "wifi.router"),
    ServiceEntry(route: "unifidetail", label: "Netz-Details", icon: "chart.bar"),
    ServiceEntry(route: "lava", label: "Lava", icon: "drop.fill"),
    ServiceEntry(route: "campfire", label: "Lagerfeuer", icon: "flame.fill"),
    ServiceEntry(route: "newsticker", label: "News", icon: "newspaper"),
    ServiceEntry(route: "kidsnews", label: "Kids-News", icon: "sparkles"),
    ServiceEntry(route: "wordoftheday", label: "Wort des Tages", icon: "text.book.closed"),
    ServiceEntry(route: "tasks", label: "Tasks", icon: "checklist"),
    ServiceEntry(route: "imageslider", label: "Images", icon: "photo.on.rectangle.angled"),
    ServiceEntry(route: "pixelgifs", label: "GIFs", icon: "film"),
    ServiceEntry(route: "weatherweek", label: "Wetterwoche", icon: "cloud.sun"),
    ServiceEntry(route: "watchfaces", label: "Uhr", icon: "clock"),
    ServiceEntry(route: "screensaver", label: "Screensaver", icon: "zzz"),
    ServiceEntry(route: "video", label: "Video", icon: "video"),
    ServiceEntry(route: "schimpfolino", label: "Schimpfolino", icon: "quote.bubble"),
    ServiceEntry(route: "jokeoftheday", label: "Witz des Tages", icon: "face.smiling"),
    ServiceEntry(route: "status", label: "Status", icon: "waveform.path.ecg"),
]

/// The off button (stops every service on the Pi).
let offEntry = ServiceEntry(route: "off", label: "Aus", icon: "power")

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

    var label: String {
        switch self {
        case .left: return "Links"
        case .center: return "Mitte"
        case .right: return "Rechts"
        }
    }
}

/// The fixed swatch palette from the web frontend.
let colorSwatches = ["#FFFFFF", "#FF0000", "#00FF00", "#0000FF", "#FFFF00", "#FF00FF", "#00FFFF"]
