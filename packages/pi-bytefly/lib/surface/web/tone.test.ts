/**
 * The tone contract: a `bf-tone--*` modifier paints its own theme token, after the default colour
 * of the element that wears it. The browser matrix covers the paint; this suite holds the rule
 * and the token distinctness without a browser.
 */

import { describe, expect, test } from "bun:test";
import { WEB_COMPONENTS_CSS } from "./components.ts";
import { WEB_THEME_TOKENS } from "./tokens.ts";

const TONES = [
	{ modifier: "bf-tone--warn", token: "--warn" },
	{ modifier: "bf-tone--dim", token: "--dim" },
	{ modifier: "bf-tone--success", token: "--success" },
] as const;

describe("a tone's paint contract", () => {
	test("maps each modifier to its token, never a literal", () => {
		for (const { modifier, token } of TONES) {
			expect(WEB_COMPONENTS_CSS, modifier).toContain(`.${modifier}{color:var(${token})}`);
		}
		expect(WEB_COMPONENTS_CSS).not.toMatch(/\.bf-tone--[a-z]+\{color:#/);
	});

	test("declares the modifiers after the defaults they must beat", () => {
		const defaults = Math.max(
			WEB_COMPONENTS_CSS.indexOf(".bf-tag{"),
			WEB_COMPONENTS_CSS.indexOf(".bf-live{"),
			WEB_COMPONENTS_CSS.indexOf(".bf-reload{"),
		);
		expect(defaults).toBeGreaterThan(-1);
		for (const { modifier } of TONES) {
			expect(WEB_COMPONENTS_CSS.indexOf(`.${modifier}{`), modifier).toBeGreaterThan(defaults);
		}
	});

	test("keeps the three painted tones distinct in both appearances", () => {
		for (const appearance of ["dark", "light"] as const) {
			const tokens = WEB_THEME_TOKENS[appearance];
			expect(tokens["--warn"], `${appearance} warn and dim`).not.toBe(tokens["--dim"]);
			expect(tokens["--dim"], `${appearance} dim and muted`).not.toBe(tokens["--muted"]);
			expect(tokens["--success"], `${appearance} success and warn`).not.toBe(tokens["--warn"]);
		}
	});
});
