/**
 * The key table: six actions, and the hint row that names them.
 *
 * The point of the table is that these cannot drift — a key with no hint, a hint
 * naming a binding that does not exist, or a retired key that still answers all fail
 * here. Movement is deliberately absent: it belongs to `lib/surface/tui/cursor.ts` for every
 * screen in the package, so the suite asserts the split as well as the table.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { navIntent } from "../../../lib/surface/tui/cursor.ts";
import { fakeTheme } from "../../../test/helpers/fakes.ts";
import type { PanelSection } from "./types.ts";
import { hintRow, hintsFor, keyFor, PANEL_KEYS } from "./tui/keys.ts";

const SECTIONS: readonly PanelSection[] = ["extensions", "skills", "settings"];

describe("the key table", () => {
	test("binds six actions, each once", () => {
		const ids = PANEL_KEYS.map((key) => key.id);

		expect(ids).toEqual(["close", "nextSection", "act", "reset", "filter"]);
		expect(new Set(ids).size).toBe(ids.length);
	});

	test("reads the six keys", () => {
		expect(keyFor("\u001b")).toBe("close");
		expect(keyFor("\u0003")).toBe("close");
		expect(keyFor("\t")).toBe("nextSection");
		expect(keyFor(" ")).toBe("act");
		expect(keyFor("u")).toBe("reset");
		expect(keyFor("/")).toBe("filter");
	});

	test("leaves every retired key unbound", () => {
		// `?` and `Enter` had a body and a growth of their own; `s` a scope; `h`/`l` and
		// `Shift+Tab` were section aliases; `[`/`]` jumped groups; the last four were
		// retired before them, and stay retired here so none of them creeps back.
		for (const retired of ["?", "\r", "s", "h", "l", "\u001b[Z", "[", "]", "!", "R", "J", "x", "z"]) {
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

	test("names the six actions a reader needs first", () => {
		expect(text("extensions")).toContain("Esc close");
		expect(text("extensions")).toContain("Space toggle");
		expect(text("extensions")).toContain("Tab section");
		expect(text("extensions")).toContain("/ filter");
		expect(text("settings")).toContain("Space change");
		expect(text("settings")).toContain("u reset");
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
			for (const retired of ["?", "Enter", "s scope"]) {
				const shown = text(section).includes(retired);

				expect({ section, retired, shown }).toEqual({ section, retired, shown: false });
			}
		}
	});

	test("fits the width it is given, leading with the way out", () => {
		for (const width of [24, 40, 60, 120]) {
			const line = hintRow({
				theme: fakeTheme,
				width,
				section: "extensions",
				state: { filtering: true, scope: "global" },
				editing: false,
			});

			expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			expect(line).toContain("Esc");
		}
	});

	test("shows an editor's own keys, and a notice in place of the hints", () => {
		const editing = hintRow({
			theme: fakeTheme,
			width: 80,
			section: "settings",
			state: { filtering: false, scope: "global" },
			editing: true,
		});
		const noticed = hintRow({
			theme: fakeTheme,
			width: 80,
			section: "settings",
			state: { filtering: false, scope: "global" },
			editing: false,
			notice: "Project is not trusted",
		});

		expect(editing).toContain("Esc cancel");
		expect(editing).toContain("Enter save");
		expect(editing).not.toContain("u reset");
		expect(noticed).toContain("Project is not trusted");
		expect(noticed).not.toContain("Tab section");
	});
});
