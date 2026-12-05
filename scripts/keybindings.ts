/**
 * The keybindings a capture installs, so a frame draws the keys a session draws
 * (dev tooling).
 *
 * Pi builds a fold hint by asking its live keybinding registry — `keyHint` inside
 * its own renderers, `keyText(EXPAND_KEYBINDING)` inside this package's — and a
 * capture process starts no session, so the registry holds pi-tui's bindings alone.
 * Every hint then draws a gap where the key belongs: `... (200 more lines, 210
 * total,  to expand)`, in the gallery and in the committed PNG beside it.
 *
 * `scripts/theme.ts` installs the other global a capture needs, the theme; this is
 * the keybindings half, and the two surfaces that draw a chord take it from here so
 * neither can drift from the other.
 */

import { KeybindingsManager, setKeybindings, TUI_KEYBINDINGS } from "@earendil-works/pi-tui";

/**
 * Pi's default app keybindings, hand-copied.
 *
 * The merged map lives in an internal `dist/core/keybindings.js` this package does
 * not import, so the table is written out; the two capture surfaces draw chords
 * from this subset alone — the fold key and the header's help rows — and a chord
 * they do not name is one neither of them shows.
 */
const APP_BINDINGS = {
	"app.interrupt": { defaultKeys: "escape", description: "Cancel or abort" },
	"app.clear": { defaultKeys: "ctrl+c", description: "Clear editor" },
	"app.exit": { defaultKeys: "ctrl+d", description: "Exit when editor is empty" },
	"app.suspend": { defaultKeys: "ctrl+z", description: "Suspend to background" },
	"app.tools.expand": { defaultKeys: "ctrl+o", description: "Toggle tool output" },
	"app.thinking.toggle": { defaultKeys: "ctrl+t", description: "Toggle thinking blocks" },
	"app.thinking.cycle": { defaultKeys: "shift+tab", description: "Cycle thinking level" },
	"app.model.cycleForward": { defaultKeys: "ctrl+p", description: "Cycle to next model" },
	"app.model.select": { defaultKeys: "ctrl+l", description: "Open model selector" },
	"app.editor.external": { defaultKeys: "ctrl+g", description: "Open external editor" },
	"app.message.followUp": { defaultKeys: "alt+enter", description: "Queue follow-up message" },
	"app.clipboard.pasteImage": { defaultKeys: "ctrl+v", description: "Paste from clipboard" },
} as const;

/**
 * Install Pi's default keybindings into this process.
 *
 * Defaults rather than `KeybindingsManager.create()`, which reads the machine's own
 * config file: a committed image is drawn once and read by everyone, so it shows
 * the chords a session starts with, not the ones this checkout happens to rebind.
 */
export function useDefaultKeybindings(): void {
	setKeybindings(new KeybindingsManager({ ...TUI_KEYBINDINGS, ...APP_BINDINGS }));
}
