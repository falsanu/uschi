# Uschi app icon

A speech bubble with a smiling face, drawn as LED dots on a black matrix.
The blue follows the display header (`0x075078` in `display/src/header.ts`), brightened so it glows on black (about `#36A9E8`).

| Master | Used for |
| --- | --- |
| `uschi-icon.svg` | iOS AppIcon (1024 px, no alpha) and the web apple-touch-icon (180 px) |
| `menubar-template.svg` | macOS menu bar template image (18/36/54 px), crisp pixels, black on transparent |
| `favicon.svg` | web favicon (`frontend/src/favicon.svg`) |

`frontend/src/logo.svg`, the logo in the web header, is `uschi-icon.svg` without the black background and the unlit dots, its viewBox cropped to the lit ones.

Regenerate the PNGs with `rsvg-convert` (Homebrew `librsvg`):

```bash
rsvg-convert -w 1024 uschi-icon.svg -o ../../../ios/UschiApp/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png
rsvg-convert -w 180 uschi-icon.svg -o ../../../frontend/src/apple-touch-icon.png
rsvg-convert -w 18 menubar-template.svg -o ../../../ios/UschiMenuBar/Resources/Assets.xcassets/MenuBarIcon.imageset/MenuBarIcon.png
rsvg-convert -w 36 menubar-template.svg -o ../../../ios/UschiMenuBar/Resources/Assets.xcassets/MenuBarIcon.imageset/MenuBarIcon@2x.png
rsvg-convert -w 54 menubar-template.svg -o ../../../ios/UschiMenuBar/Resources/Assets.xcassets/MenuBarIcon.imageset/MenuBarIcon@3x.png
```
