# Uschi · iPhone and iPad interface specification

Read this file first after extracting the archive. Open the reference PNGs at their original aspect ratios when implementing the corresponding screen. All dimensions below are SwiftUI points. The screenshots are historical design references. Use the specified toolbar placements where the current design differs from a capture.

Use this guide when building or reviewing Uschi in SwiftUI. Apply each pattern where the user's task calls for it. Examples such as a collection, editor or assistant describe screen shapes. Uschi's product requirements determine which screens exist.

## Visual language

Use a dark-only appearance throughout the app, including presentations. Start with native navigation, controls, system typography and SF Symbols. Let the user's content occupy the largest and most legible part of the screen.

| Element | Treatment |
| --- | --- |
| AccentColor | Uschi blue from the app icon, sRGB red 0.212, green 0.663, blue 0.910, alpha 1 (approximately #36A9E8; the display header's 0x075078, brightened). Keep one asset per app catalog (iOS app and macOS menu bar app). |
| Accent use | Reserve the blue accent for the primary action, current selection, focus, active state and occasional meaningful artwork. Keep passive bars, section headers and containers neutral. |
| Text | Use semantic primary and secondary foregrounds. On solid accent blue use black for primary content and black at 60% opacity for secondary content. A text field with its own background uses its normal field foreground, including while typing. |
| Type | Use system text styles that scale with Dynamic Type. Use secondary caption text for a field label and a primary callout for its selected value when stacked. Use monospaced digits for changing or aligned numbers. |
| Cards | Use a semantic secondary background, a subtle separator or fine stroke where needed, and the radius specified for each component below. Let grouped lists and forms draw their own cards. |
| Symbols | Match the weight and visible size of adjacent SF Symbols. Preserve aspect ratio and scale custom template artwork with Dynamic Type. Give every icon-only action a localized name. |
| Primary button | Use the native bordered prominent style with the app tint, semibold subheadline and primary on-accent foreground. When disabled, preserve the native disabled appearance and use a secondary foreground. |

## Navigation and available space

On a compact iPhone, give each navigation level the screen. For a collection-based workflow, use a single NavigationStack. Tapping an item pushes its detail. If the detail has several peer modes, place a native TabView there. Push substantial configuration for the current mode one level deeper. Keep Back predictable and preserve the item and mode when the user returns.

Give each tab a stable identity and its own content. Bind its content to that tab's mode. Let TabView manage appearance and task cancellation. Keep selection, edits and other user state above layouts that rotation or resizing can replace.

On regular widths, use a native NavigationSplitView when a persistent collection helps navigation. Put contextual settings in a trailing native inspector when space permits. Mount the inspector only in the layout that presents it. Prioritize readable main content and access to navigation when a window narrows. A small temporary control group can use a popover at regular width and a sheet or push at compact width.

Use actual scene space, size classes and safe areas. Let iOS position bars and own their orientation. If Uschi supports a divided display, use reported division and occlusion regions and available space to place related views. Keep controls clear of the division and retain state across posture changes. Gate optional APIs against Uschi's deployment target.

## Lists, cards and alignment

For a compact grouped collection, use an inset-grouped list with one card per group. Put ungrouped items together. Give group headers and rows matching 16 pt horizontal insets and one shared leading symbol column. Keep child titles on that alignment. Use full-width separators between rows. A collapsed group keeps its identifying symbol, name, useful count and neutral trailing disclosure visible.

Let rows grow with their content. Absent metadata takes zero height. If returning users need to recognize the last opened item, tint its title, relevant metadata and navigation symbols in the accent blue and expose the selected accessibility trait. Preserve independent status colors. The disclosure still indicates that tapping opens the item.

For a marked item, center the color dot on the title line. A 10 pt dot with an 8 pt gap is the reference size. Align wrapped description lines with the title. Give the item a readable name or state alongside color.

Use labeled name/value pairs for comparable details. Put the most useful values first. Reveal secondary detail inline when requested. In a two-column control group align the outer controls to the leading and trailing edges. Center the middle control in a three-column group. When scaled content cannot fit, switch the whole group to leading-aligned rows. Keep independent actions, such as show/hide and disclosure, separately operable.

## Commands and feedback

Keep frequent contextual actions in the toolbar. Navigation belongs leading and the primary action trailing, subject to native placement. A single show/hide command gets a direct button. Use a picker for a choice, a toggle for an on/off setting, and a menu for related commands. Reserve segmented controls for a small set of peer choices that benefit from remaining visible.

In a context menu, show the commands that apply to the selected object in a stable order. Keep a temporarily unavailable command visible and disabled. Omit commands that have no meaning for that object. Use text labels and native submenu indicators. Keep essential actions reachable without a long press, swipe or hover.

Show routine success, validation and recoverable errors near the affected action or field. Use an alert for an urgent decision. If the user can correct an entry, retain the input and explain what needs changing.

## Sheets and editing

Use one sheet for a focused task. Keep multi-step work in the same presentation. Give every app-owned sheet an opaque grouped system background using presentationBackground(Color(uiColor: .systemGroupedBackground)). Keep native Form and List backgrounds inside it. Let iOS style system-owned pickers and share sheets.

| Task | Composition |
| --- | --- |
| Browse many rows | Use a grouped Form with native sections, scrolling, row insets and separators. |
| Edit a few settings | On touch devices use a NavigationStack containing a Form. Put related fields in a Section, explanatory detail in its footer, and a single inline navigation title above. Use native sheet sizing and top toolbar actions. |
| Complete a sequence | Use a consistent step heading, visible progress, room for instructions and stable navigation. Align a heading symbol vertically with its title and align supporting text with the title's leading edge. Give sibling choice cards equal dimensions even when descriptions wrap. |

In an editing sheet, put a neutral xmark in the leading cancellation placement. Place one prominent positive action trailing, usually a checkmark for Save or Apply. Enable it when input is valid. In a read-only sheet, put the neutral close xmark trailing. Confirm dismissal if it would discard meaningful edits. Destructive actions, including overwriting saved user content, use a descriptive symbol, the destructive role and a red foreground.

Prefer icon-only actions in the sheet's upper toolbar to leave space for the inline title. Give them localized accessibility labels and pointer help. Keep alert and menu commands textual. In an assistant, keep Cancel leading and group Back and Next chevrons together trailing. Leave both arrows visible and disable unavailable steps. Keep Back neutral and request an accent foreground for Next. Use the native group's readable foreground treatment.

Align custom header, body and footer edges using their actual visible gutters. Native containers already add insets. Keep outer margins separate from card padding. Let the scroll view extend to adjacent chrome, with breathing room inside the scrolling content and a full-length indicator track.

## Narrow inspectors and accessibility

In a narrow iPad inspector, use one direct Form child per logical selection. For a textual menu, stack a secondary caption above a full-width primary value with a trailing secondary menu chevron. Put the separator below the pair and expose one accessible control with its label and current value. Keep toggles, steppers and short numeric accessories horizontal. For long read-only details, stack the primary label above the secondary value.

Give each touch action at least 44 × 44 pt, including small toolbar symbols and adjacent row accessories. Use native buttons and control roles. Provide a visible or named accessible alternative for gestures, logical keyboard focus order, and VoiceOver labels, values and selected states. Make explanations available on touch. Respect Reduce Motion and keep state changes understandable with animation disabled. Format values with locale-aware formatters and allow labels to wrap.

## Before accepting a screen

1. Pick an existing Uschi screen with the same interaction role. Reuse its heading, rows, card treatment and action placement. If this is the first such screen, use the matching pattern above.
2. Open it through its normal navigation path. Check compact portrait, landscape and the largest supported text sizes with long localized labels. For iPad, also check full, half and narrow window widths.
3. Exercise empty, populated, selected, editing, disabled and failure states where applicable. Open and dismiss the keyboard. Check newly typed text, scrolling, final-row reachability and unsaved dismissal.
4. Return through navigation, switch tabs repeatedly and resize while editing. Verify that the expected content is visible and the user's place and input survive.
5. Inspect rendered alignment, contrast and focus order. Operate the main task with VoiceOver and Full Keyboard Access. Report which device sizes and states you actually inspected.

## Build the start screen

Use this composition when Uschi opens with a choice of tasks and recent items. Place one vertical ScrollView behind the entire page. Inside it, center a VStack with 34 pt between the identity block, actions and recents. Cap the stack at 980 pt, then apply 24 pt horizontal and 42 pt vertical padding. The reference adds black at 18% opacity behind the scroll surface.

1. Center Uschi's own app icon in a 92 pt square. Below it place the app title in bold largeTitle and the subtitle in secondary title3. Space these elements by 12 pt. Center wrapped text. Expose the identity block as a combined accessibility element.
2. At compact width stack action cards 12 pt apart, up to 560 pt wide. At regular width use a top-aligned row with 14 pt gaps, up to 960 pt wide. Choose short action titles that fit a line at the default text size. Let descriptions wrap to their full height.
3. For populated recents, put a leading headline 10 pt above a single grouped surface up to 720 pt wide. Use quaternary at 45% for its fill, a 1 pt quaternary outline and 12 pt corners. Inside, stack rows with zero spacing. Each plain button has 14 pt horizontal and 11 pt vertical padding, a 44 pt minimum height, and a rectangular hit shape. Use a tinted title3 symbol in a 28 pt column, a 12 pt gap, a one-line medium body title and a tertiary semibold caption chevron at the far edge. Inset each interior divider 54 pt from leading so it starts at the title. Omit the final divider.
4. For empty recents, replace the rows with a centered semibold title2 and secondary body, 10 pt apart, capped at 560 pt. If there are real capabilities to introduce, place those tiles 28 pt below. At 680 pt of available width they form a row with 20 pt gaps. Below that they stack with 16 pt gaps. The tile symbol is 32 pt medium rounded in a 60 pt circle filled with 12% accent. Use headline and secondary subheadline, 12 pt internal spacing and 16 × 20 pt horizontal/vertical padding.

### Action card construction and state

Use one Button per card. On iPhone and iPad the symbol sits above the text. Inside a leading VStack with 10 pt spacing, center the rounded medium title-size symbol and give it an additional 8 pt top and 4 pt bottom padding. Center the headline title. Leading-align the secondary subheadline description. For start cards the outer content insets are 12 top, 20 leading, 16 bottom and 20 trailing. The default content minimum width is 140. Clip the complete card to an 18 pt rounded rectangle and overlay a 1 pt stroke. Use the whole rectangle as the hit area.

| State | Fill | Stroke | Scale |
| --- | --- | --- | --- |
| Available | primary at 8% | accent at 34% | 1 |
| Pressed | primary at 15% | same as available | 0.985 |
| Pointer hover | primary at 12% | accent at 72% | 1.01 |
| Selected choice | accent at 18% | accent at 65%, or 72% on hover | normal interaction scale |
| Disabled | primary at 3.5% | secondary at 16% | rest at 1, whole card opacity 72% |

Use a 0.15 s ease-out for the hover transition and honor Reduce Motion. Available symbols use tint, disabled symbols use secondary. A selected card uses a translucent fill on dark, so its title stays primary. Reserve black lettering for a *solid* accent-blue background. Supply title as the button label, explanatory text as its hint, and optional status as its value. Add the selected trait only for the current choice. For a meaningful warning badge use semibold caption, 9 × 5 pt padding, 8 pt corners and orange at 16% behind the content.

## Build the overview and its rows

The phone portrait and iPad landscape overview images show the same card hierarchy at different widths. Build one adaptive grid of top-aligned cards. Use adaptive columns with minimum 280 and maximum 520 pt, and 16 pt gaps on both axes. Preserve the order as columns reflow. Let short cards fill their grid row so their bottom edges align.

| Part | Geometry and typography |
| --- | --- |
| Card | Leading VStack, 14 pt between header and content, 16 pt inner padding. Fill with secondary background, radius 14. Overlay separator at 55% opacity, line width 0.5. |
| Heading | HStack, 10 pt gap. Accent headline symbol in a 22 pt column. Primary title2 heading. Trailing spacer minimum 8. An optional small native action, menu or progress indicator occupies the trailing position. |
| Subtitle | Secondary caption, 2 pt below heading row, leading inset 32 pt to align with the title. |
| Values group | Zero vertical stack spacing, background at 45% opacity, 8 pt corners. |
| Standard value row | Callout, 8 pt vertical padding. Secondary label can wrap to two lines. Flexible space of at least 12 pt, primary value aligned trailing with layout priority 1. Horizontal row spacing 8 pt. Divider on bottom edge. |
| Accessibility value row | Leading VStack with 5 pt spacing. Put value and optional action on a second line. Keep the action separately accessible. Combine a read-only pair into one element. |

For a reference implementation of the outer geometry, put the padding *inside* the background and stroke. Put the grid gap outside each card.

```swift
LazyVGrid(columns: [GridItem(.adaptive(minimum: 280, maximum: 520),
                             spacing: 16, alignment: .top)],
          alignment: .leading, spacing: 16) {
    ForEach(items) { item in
        VStack(alignment: .leading, spacing: 14) {
            cardHeading(item)
            cardRows(item)
        }
        .padding(16)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(.background.secondary, in: .rect(cornerRadius: 14))
        .overlay {
            RoundedRectangle(cornerRadius: 14)
                .stroke(.separator.opacity(0.55), lineWidth: 0.5)
                .allowsHitTesting(false)
        }
    }
}
```

Here, items, cardHeading and cardRows stand for Uschi's own data and views.

## Build an iPad workspace

Use one NavigationSplitView with a leading sidebar and a detail destination. In the reference, the sidebar requests 260 pt minimum, 280 ideal and 340 maximum. Bind both column visibility and preferred compact column. Show the user's current selection in the sidebar. Give the main task the detail region. When the task has peer modes, use a native mode picker in the workspace toolbar. Keep commands scoped to the current selection. The floating bottom tab bar in the compact phone capture belongs to the phone composition.

| Window condition | What the user sees and does |
| --- | --- |
| Wide with settings closed | Sidebar and detail can coexist. Detail uses the available width. The sidebar can be hidden for a full-width overview. |
| Wide with settings open | Contextual controls occupy a native trailing inspector. Keep the selected object and mode visible. The content grid reflows against the space actually left. |
| Intermediate width | Keep the main task readable. Allow native columns to collapse and settings to adapt. Preserve a visible route back to the collection and a toolbar action to reopen settings. |
| Narrow window or large text | Use the system's compact navigation and inspector presentation. Stack long choices and metrics. Keep every field and the confirmation action reachable by scrolling or keyboard. |
| Resize while editing | Preserve draft, selection, mode and focus where possible. Move the same controls into the new layout. Returning to a wider window restores the ongoing task. |

A narrow inspector reference width is 279 pt. Measure inside the Form row after system insets before choosing a multi-column layout. A section header names the subject once. In its collapsed summary show the current value leading-aligned. For expandable content decide which identifying information must remain visible when collapsed. Use the same row for the full selection label and its value so the platform draws a single separator below them.

For dense metrics use caption2 for the secondary label and monospaced caption for the value. Align a unit or small status symbol to the value's first baseline. In multi-column mode align each cell's contents as well as its frame. Switch the entire group to stacked rows when the scaled minimum cells no longer fit. Offer an accessible information button for unfamiliar abbreviations. A static readout can remain outside keyboard focus.

For iPad pointer interaction, apply hover feedback to the actual control. Preserve the native focus outline and keyboard activation. A drag-and-drop operation, swipe or context menu that changes content needs a discoverable command for touch and keyboard users. Test with the software keyboard visible as well as a hardware keyboard attached.

## Build a guided sheet

Use a native touch navigation title and stable toolbar above a fixed progress strip. In the strip give every step an equal-width 5 pt capsule, with 8 pt between capsules. Fill completed and current steps with accent. Use secondary at 22% for later steps. Apply 28 pt horizontal and 12 pt vertical padding to the strip. Present it as a single localized progress announcement such as “Step 2 of 4”.

Below the strip use one ScrollView. Cap the leading-aligned step body at 680 pt before adding 28 pt horizontal and 32 pt vertical padding. Center that block in the remaining width. On iPad the sheet can float above the workspace. On iPhone keep all content reachable when the keyboard or safe area reduces its height.

For a step heading use a tinted rounded medium title-size symbol in a 38 pt column, then a 12 pt gap to a semibold title3 heading. Align the symbol's center to the title's center independently of the supporting text. Place secondary body copy below the title and let it wrap. For an instruction row use the same symbol column, a top-aligned HStack and a 16 pt gap to body text. The archived assistant images demonstrate this body hierarchy. For controls use the touch toolbar rules above.

In a compact create/edit sheet, show a menu-style Picker only when the user has meaningful choices. Exclude immutable overwrite targets. Show a text field only when the chosen operation needs text. Preserve Return behavior, keyboard focus and the user's draft when presenting a destructive overwrite confirmation.

## In-content waiting and empty states

For an unavailable or temporarily blocked primary surface, center a panel over that surface. Use thinMaterial for this panel. App-owned modal sheets use the opaque grouped background specified earlier. Hide decorative artwork from accessibility and give progress a meaningful spoken label.

| Panel geometry in pt | iPhone | iPhone compact height | iPad |
| --- | ---: | ---: | ---: |
| Maximum width | 360 | 360 | 680 |
| Header height | 72 | 48 | 144 |
| Symbol size | 42 | 34 | 84 |
| Header-to-content spacing | 12 | 8 | 24 |
| Horizontal padding | 24 | 24 | 48 |
| Vertical padding | 22 | 16 | 40 |
| Corner radius | 20 | 20 | 24 |

Disable conflicting interaction as soon as processing begins. The reference delays its progress presentation by 500 ms to avoid a flash during short operations. For an empty collection that still permits creation, leave the creation action available.

## Visual reference index

These original release captures are included in the references folder. Read them for composition, spacing, native chrome and control hierarchy. Substitute Uschi's own content, iconography and terminology. Use the specifications above for current settings and assistant actions. The images document one OS appearance and text size.

| Open this image | Compare these features |
| --- | --- |
| [iPhone overview](references/iphone-overview.png) | Single column, title and symbol alignment, row dividers, bottom tabs |
| [iPhone overview in landscape](references/iphone-landscape.png) | Same information at compact height, toolbar and grid reflow |
| [iPhone collection editor](references/iphone-collection.png) | Section headers, row selection, trailing detail and action placement |
| [iPhone assistant](references/iphone-assistant.png) | Step progress, heading, instructions and available breathing room |
| [iPad overview in landscape](references/ipad-overview.png) | Four columns at this width, equal row heights and native toolbar grouping |
| [iPad overview in portrait](references/ipad-portrait.png) | Same sections reflow to three columns at this width |
| [iPad inspector](references/ipad-inspector.png) | Width given to main content and accessory placement in the trailing form |
| [iPad collection editor](references/ipad-collection.png) | Floating grouped sheet, surrounding workspace, selection and row hierarchy |
| [iPad assistant](references/ipad-assistant.png) | Centered step content in a floating presentation |

For visual acceptance, capture Uschi with the same orientation, OS appearance and text size. Compare equivalent controls at the same point scale. Check the first title baseline, symbol column, text edges, corner curvature, separator thickness, wrapping and toolbar alignment. Repeat at half-width and one-third-width on iPad. Those narrower windows exercise adaptive behavior beyond the supplied full-window reference images.
