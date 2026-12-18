/**
 * The card face's Chrome-free claims: its kind label, colour pairings, monogram, paper, turn and
 * spoken activity word, carried from the retired view suites. No browser needed.
 */

import { describe, expect, test } from "bun:test";
import { ratio } from "@gavin-hu/pi-bytefly/lib/base/colour.ts";
import { WEB_THEME_CSS, WEB_THEME_TOKENS } from "@gavin-hu/pi-bytefly/lib/surface/web/tokens.ts";
import { BOARD_CLIENT_JS } from "./client.ts";
import { BOARD_CSS, LANE_PAPER } from "./styles.ts";

/** `#rrggbb` (or `#rgb`) and `rgba(r,g,b,a)` as channels. */
function channels(colour: string): { rgb: [number, number, number]; alpha: number } {
	const hex = colour.trim();
	const rgba = /^rgba?\(([^)]+)\)$/.exec(hex);
	if (rgba !== null) {
		const parts = (rgba[1] as string).split(",").map((part) => Number.parseFloat(part.trim()));
		return { rgb: [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0], alpha: parts[3] ?? 1 };
	}
	const raw = hex.replace("#", "");
	const full =
		raw.length === 3
			? raw
					.split("")
					.map((char) => char + char)
					.join("")
			: raw;
	return {
		rgb: [0, 2, 4].map((at) => Number.parseInt(full.slice(at, at + 2), 16)) as [number, number, number],
		alpha: 1,
	};
}

/** One colour laid over an opaque one: what a lane's tinted paper is. */
function over(top: string, bottom: string): string {
	const { rgb, alpha } = channels(top);
	const base = channels(bottom).rgb;
	return `#${rgb
		.map((channel, at) =>
			Math.round(channel * alpha + (base[at] ?? 0) * (1 - alpha))
				.toString(16)
				.padStart(2, "0"),
		)
		.join("")}`;
}

describe("the kind on the card face", () => {
	test("is a quiet word, with its breaking marker inside the same label", () => {
		expect(BOARD_CLIENT_JS).toContain('el("span", "bf-row__kind", card.type === undefined ? "" : card.type)');
		expect(BOARD_CLIENT_JS).toContain('el("span", "bf-row__breaking", "breaking")');
		expect(BOARD_CSS).toMatch(/\.bf-row__kind\{[^}]*color:var\(--muted\)/);
		expect(BOARD_CSS).not.toMatch(/\.bf-row__kind\{[^}]*border:/);
		expect(BOARD_CSS).not.toMatch(/\.bf-row__kind\{[^}]*color:var\(--(warn|danger|accent)\)/);
		expect(BOARD_CSS).toMatch(/\.bf-row__breaking\{[^}]*color:var\(--warn\)/);
		expect(BOARD_CSS).toMatch(/\.bf-row__title\{[^}]*-webkit-line-clamp:2/);
	});
});

describe("the row's type", () => {
	test("leads the title at the base step, and sets the rank a step back at the lighter weight", () => {
		expect(WEB_THEME_CSS).toContain("--fs-xs:12px;--fs-sm:13px;--fs-md:14px;--fs-base:15px");
		expect(WEB_THEME_CSS).toContain("--fw-normal:400;--fw-medium:500");
		expect(BOARD_CSS).toContain(
			".board-row__head .bf-row__title{appearance:none;border:0;background:none;padding:0;text-align:left;cursor:pointer;font-size:var(--fs-base);font-weight:var(--fw-medium)}",
		);
		expect(BOARD_CSS).toContain(".board-row__priority{font:var(--fw-normal) var(--fs-xs) var(--font-ui)}");
	});
});

describe("the faint tier on a card", () => {
	test("clears AA on every lane's paper, for the tier a card prints", () => {
		for (const appearance of ["dark", "light"] as const) {
			const tokens = WEB_THEME_TOKENS[appearance];
			for (const [role, token] of Object.entries(LANE_PAPER)) {
				const paper = over(tokens[token] as string, tokens["--surface"] as string);
				for (const tier of ["--muted"] as const) {
					expect(
						ratio(tokens[tier] as string, paper),
						`${appearance} ${tier} on the ${role} paper`,
					).toBeGreaterThanOrEqual(4.5);
				}
			}
		}
	});
});

describe("the agent monogram", () => {
	test("labels a monogram in the text colour, and leaves the lead's inverted", () => {
		const body = (pattern: RegExp): string => {
			const found = pattern.exec(BOARD_CSS)?.[1];
			expect(found, String(pattern)).toBeDefined();
			return found ?? "";
		};
		const plain = body(/^\.board-agent__monogram\{([^}]*)\}/m);
		expect(plain, "a monogram sits on the wash").toContain("background:var(--accent-soft)");
		expect(plain, "and its label is the text colour").toContain("color:var(--text)");
		expect(plain, "never the accent").not.toMatch(/(^|[;{])color:var\(--accent\)/);
		const lead = body(/^\.board-agent\[data-lead="1"\] \.board-agent__monogram\{([^}]*)\}/m);
		expect(lead, "the lead's monogram is the accent fill").toContain("background:var(--accent)");
		expect(lead, "with the canvas colour on it").toContain("color:var(--on-accent)");
		for (const appearance of ["dark", "light"] as const) {
			const tokens = WEB_THEME_TOKENS[appearance];
			const wash = over(tokens["--accent-soft"] as string, tokens["--raised"] as string);
			expect(ratio(tokens["--text"] as string, wash), `${appearance} monogram on the wash`).toBeGreaterThanOrEqual(4.5);
			expect(
				ratio(tokens["--on-accent"] as string, tokens["--accent"] as string),
				`${appearance} lead monogram on the fill`,
			).toBeGreaterThanOrEqual(4.5);
		}
	});
});

describe("the agent card's paper and its turn", () => {
	test("draws the turn as the ring a landed write wears, never the ground", () => {
		expect(BOARD_CSS).not.toContain('.board-agent[data-state="working"]');
		expect(BOARD_CSS).not.toMatch(/\.board-agent[^{]*\{[^}]*--paper:var\(--accent-soft\)/);
		const declarations = (pattern: RegExp): string => {
			const found = pattern.exec(BOARD_CSS)?.[1];
			expect(found, String(pattern)).toBeDefined();
			return found ?? "";
		};
		const turn = declarations(/^\.board-agent\[data-working="1"\]\{([^}]*)\}/m);
		expect(turn, "the ring an arriving write wears, held for the whole turn").toBe(
			declarations(/^\.bf-lane \.board-row\[data-changed="true"\]\{([^}]*)\}/m),
		);
		expect(turn, "a ring, never a shadow on the card").not.toContain("box-shadow");
		expect(turn, "and never a fill").not.toContain("--paper");
	});

	test("clears AA for the two tiers a presence card prints, on the ground it sits on", () => {
		for (const appearance of ["dark", "light"] as const) {
			const tokens = WEB_THEME_TOKENS[appearance];
			for (const paper of ["--raised", "--danger-soft"] as const) {
				const ground = over(tokens[paper] as string, tokens["--canvas"] as string);
				for (const tier of ["--text", "--muted"] as const) {
					expect(
						ratio(tokens[tier] as string, ground),
						`${appearance} ${tier} on the ${paper} ground`,
					).toBeGreaterThanOrEqual(4.5);
				}
			}
		}
	});

	test("wears the brand ink on the card's number, and paints no stripe", () => {
		expect(BOARD_CSS).toContain(
			'.bf-lane .board-row[data-rule="brand"] .bf-row__id{color:var(--lane-role,var(--accent))}',
		);
		expect(BOARD_CSS).not.toContain('.bf-lane .board-row[data-rule="brand"]::before');
		expect(BOARD_CSS).not.toContain('.board-mail[data-rule="brand"]::before');
		expect(BOARD_CSS).toContain(".bf-lane .board-row:hover{transform:translateY(-2px);box-shadow:var(--shadow-1)}");
		expect(BOARD_CSS).toMatch(/@media \(prefers-reduced-motion:no-preference\)\{[\s\S]*board-row:hover/);
		expect(BOARD_CSS).not.toContain("::before{background:var(--border)}");
	});
});

describe("the path hints on a card", () => {
	test("clip a long path inside the row, keep the whole value on its hover, and set it in mono", () => {
		expect(BOARD_CSS).toContain(".board-row__paths li{min-width:0;max-width:100%}");
		expect(BOARD_CSS).toContain(
			".board-row__paths .bf-tag{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;font-family:var(--font-mono)}",
		);
		expect(BOARD_CLIENT_JS).toContain("hint.title = shown[i];");
	});
});

describe("a session's name on the faces", () => {
	test("prints the team's word and keeps the address on the hover only when they differ", () => {
		expect(BOARD_CLIENT_JS).toContain("var name = board.nameOf(view, agent);");
		expect(BOARD_CLIENT_JS).toContain(
			'if (name !== agent.label) title.title = "Addressed as " + agent.label + " on the bus.";',
		);
		expect(BOARD_CLIENT_JS).toContain("var heldBy = board.nameOf(board.view, card.owner);");
		expect(BOARD_CLIENT_JS).toContain("var address = board.addressOf(board.view, card.owner);");
		expect(BOARD_CLIENT_JS).toContain(
			'if (heldBy !== address) owner.title = "Addressed as " + address + " on the bus.";',
		);
		expect(BOARD_CLIENT_JS).toContain(
			'if (heldBy !== address) holder.title = "Addressed as " + address + " on the bus.";',
		);
		expect(BOARD_CLIENT_JS).toContain('return name === address ? name : name + " (" + address + ")";');
		expect(BOARD_CLIENT_JS).toContain("return row === undefined ? owner.label : row.label;");
		expect(BOARD_CLIENT_JS).toContain("if (owner.id !== undefined) {");
		expect(BOARD_CLIENT_JS).toContain(
			"for (var i = 0; i < rows.length; i++) if (rows[i].id === owner.id) return rows[i];",
		);
	});

	test("names a mail's recipient by the team's word, with its address on the hover", () => {
		expect(BOARD_CLIENT_JS).toContain("var name = board.nameOf(view, person);");
		expect(BOARD_CLIENT_JS).toContain("var address = board.addressed(view, person);");
		expect(BOARD_CLIENT_JS).toContain('if (address !== name) node.title = "Addressed to " + address + ".";');
	});
});

describe("a session's activity word", () => {
	test("builds no spoken age of its own, and marks the groups the ticker speaks", () => {
		expect(BOARD_CLIENT_JS).not.toContain('"working for {age}"');
		expect(BOARD_CLIENT_JS).not.toContain('"quiet for {age}"');
		expect(BOARD_CLIENT_JS).toContain('"working {age}"');
		expect(BOARD_CLIENT_JS).toContain('"quiet {age}"');
		expect(BOARD_CLIENT_JS).toContain("data-at-label");
		expect(BOARD_CLIENT_JS).not.toContain("data-at-spoken");
		expect(BOARD_CLIENT_JS).toContain("function speak(node) {");
	});
});
