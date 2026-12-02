# uschi

Uschi is a Raspberry Pi powered personal helper. You talk, she does.

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues (`falsanu/uschi`), via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage labels are used as-is: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### iOS app design

The native iOS app follows the interface specification `docs/Uschi-Design/USCHI_IOS_DESIGN.md` (dark-only visual language, navigation, layout rules; original reference captures under `docs/Uschi-Design/references/`). Read it before building or reviewing SwiftUI screens in `ios/UschiApp`.
