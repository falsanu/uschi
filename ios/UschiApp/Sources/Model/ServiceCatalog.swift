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

/// A group of module buttons, as the web frontend groups them
/// (frontend/src/components/ModuleButtons): one quiet divider each.
struct ServiceGroup: Identifiable {
    let title: String
    let entries: [ServiceEntry]
    var id: String { title }
}

/// The service buttons mirrored from the web module page, in the web's
/// groups and order (decision in issue #41, no SERVICES aliases,
/// lowercase routes). `off` is separate and stands apart in red.
let serviceGroups: [ServiceGroup] = [
    ServiceGroup(title: "Übersicht", entries: [
        ServiceEntry(route: "hud", label: "HUD", icon: "gauge.with.dots.needle.bottom.50percent"),
        ServiceEntry(route: "hudschool", label: "School", icon: "graduationcap"),
        ServiceEntry(route: "untis", label: "Stundenplan", icon: "calendar.badge.clock"),
        ServiceEntry(route: "bvg", label: "BVG", icon: "bus.doubledecker"),
        ServiceEntry(route: "commute", label: "Arbeitsweg", icon: "point.topleft.down.to.point.bottomright.curvepath"),
        ServiceEntry(route: "weatherweek", label: "Wetterwoche", icon: "cloud.sun"),
        ServiceEntry(route: "watchfaces", label: "Uhr", icon: "clock"),
    ]),
    ServiceGroup(title: "Zuhause", entries: [
        ServiceEntry(route: "tasks", label: "Tasks", icon: "checklist"),
        ServiceEntry(route: "washing", label: "Waschmaschine", icon: "washer"),
        ServiceEntry(route: "fluidd", label: "Fluidd", icon: "printer"),
        ServiceEntry(route: "webcam", label: "Druckerkamera", icon: "web.camera"),
        ServiceEntry(route: "spotify", label: "Spotify", icon: "music.note"),
        ServiceEntry(route: "unifi", label: "Netz", icon: "wifi.router"),
        ServiceEntry(route: "unifidetail", label: "Netz-Details", icon: "chart.bar"),
        ServiceEntry(route: "status", label: "Status", icon: "waveform.path.ecg"),
    ]),
    ServiceGroup(title: "News & Spaß", entries: [
        ServiceEntry(route: "newsticker", label: "News", icon: "newspaper"),
        ServiceEntry(route: "kidsnews", label: "Kids-News", icon: "backpack"),
        ServiceEntry(route: "soccer", label: "Soccer", icon: "soccerball"),
        ServiceEntry(route: "wordoftheday", label: "Wort des Tages", icon: "text.book.closed"),
        ServiceEntry(route: "jokeoftheday", label: "Witz des Tages", icon: "face.smiling"),
        ServiceEntry(route: "schimpfolino", label: "Schimpfolino", icon: "quote.bubble"),
    ]),
    ServiceGroup(title: "Ambiente & Medien", entries: [
        ServiceEntry(route: "lava", label: "Lava", icon: "drop.fill"),
        ServiceEntry(route: "campfire", label: "Lagerfeuer", icon: "flame.fill"),
        ServiceEntry(route: "screensaver", label: "Screensaver", icon: "moon.zzz"),
        ServiceEntry(route: "imageslider", label: "Images", icon: "photo.on.rectangle.angled"),
        ServiceEntry(route: "pixelgifs", label: "GIFs", icon: "film"),
        ServiceEntry(route: "video", label: "Video", icon: "video"),
        ServiceEntry(route: "draw", label: "Draw", icon: "scribble.variable"),
    ]),
]

/// All service buttons in group order (search, tests, menu bar).
let serviceCatalog: [ServiceEntry] = serviceGroups.flatMap(\.entries)

/// Title of the group the custom HUDs (GET /api/huds, #58) appear in.
let customHudsGroupTitle = "Eigene HUDs"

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
