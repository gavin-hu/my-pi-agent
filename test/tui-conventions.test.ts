/**
 * The renderer conventions a TUI surface has to keep.
 *
 * Four rules a text scan can hold: a component that answers Pi's `focused` check assigns both
 * halves, a tool renderer reuses `context.lastComponent` so a frame is not rebuilt from
 * scratch, the expand affordance is bound to the shared keybinding id rather than a literal
 * key, and a view describes its screen instead of drawing its own frame. The rule behind them is `docs/design-system.md`, and the modules that
 * carry it are `lib/surface/tui/README.md`.
 */

import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { dirsOf, extensionsDir, repo, SCANNED_DIRS, sourceFiles, textOf } from "./helpers/scan.ts";

/** A `renderCall(` / `renderResult(` definition at the start of a line. */
const RENDERER_DEF = /^\s*(?:async\s+)?render(?:Call|Result)\s*\(/m;
/** The raw expand keybinding id; import `EXPAND_KEYBINDING` from `lib/surface/tui/glyphs.ts`. */
const RAW_EXPAND_KEY = /"app\.tools\.expand"/;
/** A literal expand key, which ignores a rebound keybinding. */
const LITERAL_EXPAND_KEY = /Ctrl\+O|ctrl\+o/;
/** A call that draws a screen's chrome — the frame's own arithmetic, rules and footer. */
const FRAME_CALL = /\b(?:screenFrame|frameRows|screenFooter|plainRule|titleRule)\s*\(/;
/**
 * The view files that still assemble their own frame. The list may only shrink: a file that hands
 * its screen to `placeScreen` deletes its row here, and a new one is refused rather than added.
 */
const HAND_ROLLED_FRAME: readonly string[] = [
	"extensions/memory/view/memory-picker.ts",
	"extensions/question/view/question-screen.ts",
	"extensions/wechat/view/login-screen.ts",
	"extensions/wechat/view/status-screen.ts",
];

describe("renderer conventions", () => {
	test("a component that answers Pi's focus check can be assigned the flag", () => {
		// Pi's `isFocusable` is `"focused" in component`, and TUI then writes
		// `component.focused = true` when focus moves. A read-only accessor under that
		// name crashes the process on the way back to the editor, so declaring it means
		// declaring both halves — or naming the getter for what it actually returns.
		const offenders: string[] = [];
		for (const dir of SCANNED_DIRS) {
			for (const file of sourceFiles(dir)) {
				const text = textOf(file);
				if (!/\bget focused\s*\(/.test(text) || /\bset focused\s*\(/.test(text)) continue;
				offenders.push(
					`${file.slice(repo.length + 1)}: declares a getter-only \`focused\`; Pi assigns that flag, so add a setter or rename the getter`,
				);
			}
		}
		expect(offenders).toEqual([]);
	});

	test("tool renderers reuse context.lastComponent", () => {
		const offenders: string[] = [];
		for (const dir of SCANNED_DIRS) {
			for (const file of sourceFiles(dir)) {
				const text = textOf(file);
				if (RENDERER_DEF.test(text) && !text.includes("lastComponent")) {
					offenders.push(`${file.slice(repo.length + 1)}: renderer does not reuse context.lastComponent`);
				}
			}
		}
		expect(offenders).toEqual([]);
	});

	test("extensions bind the expand affordance to the shared keybinding id", () => {
		const offenders: string[] = [];
		for (const name of dirsOf(extensionsDir)) {
			for (const file of sourceFiles(join(extensionsDir, name))) {
				const relative = file.slice(repo.length + 1);
				textOf(file)
					.split("\n")
					.forEach((line, index) => {
						if (RAW_EXPAND_KEY.test(line)) {
							offenders.push(`${relative}:${index + 1}: import EXPAND_KEYBINDING from lib/surface/tui/glyphs.ts`);
						}
						if (LITERAL_EXPAND_KEY.test(line)) {
							offenders.push(`${relative}:${index + 1}: use keyText(EXPAND_KEYBINDING), not a literal key`);
						}
					});
			}
		}
		expect(offenders).toEqual([]);
	});

	test("a view describes its screen instead of drawing its own frame", () => {
		// A screen's spacing, height and closing rule have one author. A view that calls the frame's
		// own arithmetic keeps a second copy of it, which is how six screens came to hold 5, 6 and 7
		// rows for one frame. `placeScreen` takes the screen as data instead.
		const offenders: string[] = [];
		const stillRolling = new Set<string>();
		for (const name of dirsOf(extensionsDir)) {
			for (const file of sourceFiles(join(extensionsDir, name))) {
				const relative = file.slice(repo.length + 1);
				if (!relative.includes("/view/")) continue;
				if (!FRAME_CALL.test(textOf(file))) continue;
				if (HAND_ROLLED_FRAME.includes(relative)) {
					stillRolling.add(relative);
					continue;
				}
				offenders.push(`${relative}: draws its own frame; hand the screen to placeScreen`);
			}
		}
		expect(offenders).toEqual([]);
		expect([...stillRolling].sort()).toEqual([...HAND_ROLLED_FRAME].sort());
	});

	test("a screen is handed its slot, so no screen reads the terminal's height", () => {
		// Pi mounts a docked screen in the editor slot and draws the pack's chrome under it, so the rows
		// a screen may fill are `terminal − that chrome`. A screen that reads `terminal.rows` prices
		// itself at the whole terminal and loses its own bottom; only the mount asks, and only through
		// `dockSlot` (#1386). The question screen still reads it, and is named rather than silently
		// allowed: it draws its own overlay and is not mounted in the dock.
		const ALLOWED = [
			// An overlay, not a docked screen: it draws over the transcript and owns its own height.
			"extensions/question/view/question-screen.ts",
			// The startup banner, drawn above the transcript: no dock, no slot.
			"extensions/bytefly/header/component.ts",
			// The plan review is a full-screen overlay (`FULL_SCREEN_OVERLAY`): it owns the terminal.
			"extensions/plan/review.ts",
			// The module that owns the arithmetic, and says so in prose.
			"lib/surface/tui/frame.ts",
			"lib/surface/tui/dock.ts",
		];
		const offenders: string[] = [];
		for (const dir of SCANNED_DIRS) {
			for (const file of sourceFiles(dir)) {
				if (!file.endsWith(".ts") || file.endsWith(".test.ts")) continue;
				const relative = file.slice(repo.length + 1);
				if (relative.startsWith("lib/kernel/") || ALLOWED.includes(relative)) continue;
				textOf(file)
					.split("\n")
					.forEach((line, index) => {
						if (!/terminal\??\.rows/.test(line)) return;
						if (/dockSlot\(/.test(line)) return;
						offenders.push(`${relative}:${index + 1}: reads the terminal's height; ask the mount for the slot`);
					});
			}
		}
		expect(offenders).toEqual([]);
	});

	test("the dock registry is one key, owned by the kit", () => {
		// The entries live on the process because a `lib/` module may hold no state and Pi loads each
		// extension with its own module cache, so one keyed slot on `globalThis` is the only shared
		// place. One key means one file reads and writes it — a second name is a second registry.
		const offenders: string[] = [];
		for (const dir of SCANNED_DIRS) {
			for (const file of sourceFiles(dir)) {
				if (!file.endsWith(".ts")) continue;
				const relative = file.slice(repo.length + 1);
				if (relative === "lib/surface/tui/dock.ts") continue;
				if (textOf(file).includes("pi.pack.dock.chromeBelow")) {
					offenders.push(`${relative}: touches the dock registry; ask dock.ts for chromeBelow()`);
				}
			}
		}
		expect(offenders).toEqual([]);
	});
});
