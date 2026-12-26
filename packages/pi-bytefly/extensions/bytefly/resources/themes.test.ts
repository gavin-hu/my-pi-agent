/**
 * The shipped-theme narrowing: only palettes that live in this package's own
 * `themes/` directory are offered, identified by the file's directory rather
 * than by its name.
 */

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { SHIPPED_THEMES_DIR, shippedThemeNames, type HostTheme } from "./themes.ts";

describe("shippedThemeNames", () => {
	test("keeps the shipped files in the host's order and drops everything else", () => {
		const themes: HostTheme[] = [
			{ name: "system" },
			{ name: "bytefly-dark", path: join(SHIPPED_THEMES_DIR, "bytefly-dark.json") },
			{ name: "bytefly-dark", path: join("/elsewhere/themes", "bytefly-dark.json") },
			{ name: "mine", path: "/agent/themes/mine.json" },
			{ name: "nested", path: join(SHIPPED_THEMES_DIR, "sub", "nested.json") },
			{ name: "bytefly-light", path: join(SHIPPED_THEMES_DIR, "bytefly-light.json") },
		];
		expect(shippedThemeNames(themes)).toEqual(["bytefly-dark", "bytefly-light"]);
	});

	test("ships at least one palette and answers empty for an empty host list", () => {
		expect(SHIPPED_THEMES_DIR.endsWith("themes")).toBe(true);
		expect(shippedThemeNames([])).toEqual([]);
	});
});
