/**
 * The key table: seven actions, and the hint row that names them.
 *
 * The point of the table is that these cannot drift — a key with no hint, a hint
 * naming a binding that does not exist, or a retired key that still answers all fail
 * here. Movement is deliberately absent: it belongs to `lib/surface/tui/cursor.ts` for every
 * screen in the package, so the suite asserts the split as well as the table.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { navIntent } from "@gavin-hu/pi-bytefly/lib/surface/tui/cursor.ts";
import { screenHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import { fakeTheme } from "../../../../../test/helpers/fakes.ts";
import { editHints } from "./tui/settings-view.ts";
import type { PanelSection } from "./types.ts";
import { hintsFor, keyFor, PANEL_KEYS } from "./tui/keys.ts";

const SECTIONS: readonly PanelSection[] = ["extensions", "skills", "settings"];

describe("the key table", () => {
	test("binds seven actions, each once", () => {
		const ids = PANEL_KEYS.map((key) => key.id);

		expect(ids).toEqual(["close", "nextSection", "act", "scope", "reset", "filter"]);
		expect(new Set(ids).size).toBe(ids.length);
	});

	test("reads the seven keys", () => {
		expect(keyFor("\u001b")).toBe("close");
		expect(keyFor("\u0003")).toBe("close");
		expect(keyFor("\t")).toBe("nextSection");
		expect(keyFor(" ")).toBe("act");
		expect(keyFor("s")).toBe("scope");
		expect(keyFor("u")).toBe("reset");
		expect(keyFor("/")).toBe("filter");
	});

	test("leaves every retired key unbound", () => {
		// `?` and `Enter` had a body and a growth of their own; `h`/`l` and `Shift+Tab`
		// were section aliases; `[`/`]` jumped groups; the last four were retired before
		// them, and stay retired here so none of them creeps back. `s` came back for a
		// reason rather than by creep: the picker tells a reader to "switch with s"
		// (`picker/runtime.ts`), and the scope row lives only in Settings, so the key
		// is the one door Extensions and Skills have to it (card 1565).
		for (const retired of ["?", "\r", "h", "l", "\u001b[Z", "[", "]", "!", "R", "J", "x", "z"]) {
			expect({ retired, key: keyFor(retired) }).toEqual({ retired, key: undefined });
		}
	});

	test("leaves movement to the kit, which still reads it", () => {
		// The panel does not bind these, so the component falls through to navigation.
		for (const movement of [
			"\u001b[A",
			"\u001b[B",
			"j",
			"k",
			"\u001b[5~",
			"\u001b[6~",
			"\u001b[H",
			"\u001b[F",
			"g",
			"G",
		]) {
			expect({ movement, key: keyFor(movement) }).toEqual({ movement, key: undefined });
		}
		expect(navIntent("j")).toBe("down");
		expect(navIntent("k")).toBe("up");
		expect(navIntent("g")).toBe("home");
		expect(navIntent("G")).toBe("end");
	});
});

describe("the hint row", () => {
	const text = (section: PanelSection, state: Partial<Parameters<typeof hintsFor>[1]> = {}): string =>
		hintsFor(section, { filtering: false, scope: "global", ...state })
			.map((hint) => (typeof hint === "string" ? hint : hint.text))
			.join(" · ");

	test("names the seven actions a reader needs first", () => {
		expect(text("extensions")).toContain("Esc close");
		expect(text("extensions")).toContain("Space toggle");
		expect(text("extensions")).toContain("Tab section");
		expect(text("extensions")).toContain("/ filter");
		expect(text("settings")).toContain("Space change");
		expect(text("settings")).toContain("u reset");
	});

	test("names the scope key on every section, last", () => {
		// One key, three places: the scope is screen state rather than a row, so no list
		// needs a control for it — and `s scope` sits last so a narrow frame drops it
		// before it drops the way out.
		for (const section of SECTIONS) {
			expect(text(section), section).toContain("s scope");
			expect(text(section).endsWith("s scope"), `${section} ends with the scope key`).toBe(true);
		}
	});

	test("offers u only where it can do something", () => {
		// A Project override is the only thing `u` can drop from a list row.
		expect(text("extensions")).not.toContain("u reset");
		expect(text("extensions", { scope: "project" })).toContain("u reset");
		// A setting always has a default.
		expect(text("settings", { scope: "global" })).toContain("u reset");
	});

	test("replaces itself with the way out while a filter applies", () => {
		const filtered = text("extensions", { filtering: true });

		expect(filtered.startsWith("Esc clear")).toBe(true);
		expect(filtered).toContain("/ edit");
		expect(filtered).not.toContain("Space");
	});

	test("leads with the narrowing the command asked for", () => {
		expect(text("extensions", { commandFilter: "plan" }).startsWith("plan only")).toBe(true);
	});

	test("never spends the row on a key the table does not bind", () => {
		for (const section of SECTIONS) {
			for (const retired of ["?", "Enter"]) {
				const shown = text(section).includes(retired);

				expect({ section, retired, shown }).toEqual({ section, retired, shown: false });
			}
		}
	});

	test("fits the width it is given, leading with the way out", () => {
		for (const width of [24, 40, 60, 120]) {
			const line = screenHint(fakeTheme, width, hintsFor("extensions", { filtering: true, scope: "global" }));

			expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			expect(line).toContain("Esc");
		}
	});

	test("drops the scope key before the way out", () => {
		const state = { filtering: false, scope: "global" } as const;
		const narrow = screenHint(fakeTheme, 24, hintsFor("extensions", state));
		const wide = screenHint(fakeTheme, 120, hintsFor("extensions", state));

		expect(wide).toContain("s scope");
		expect(narrow).toContain("Esc");
		expect(narrow).not.toContain("s scope");
	});

	test("shows an editor's own keys, and none that cannot work while typing", () => {
		// A notice takes the same row through the base's `notify`, which `field.test.ts` holds.
		const editing = screenHint(fakeTheme, 80, editHints());

		expect(editing).toContain("Esc cancel");
		expect(editing).toContain("Enter save");
		expect(editing).not.toContain("u reset");
	});
});
