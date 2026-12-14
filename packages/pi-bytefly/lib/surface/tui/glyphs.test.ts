/**
 * The shared UI vocabulary: `GLYPHS`, `ARROW` and `SEPARATORS`.
 *
 * Split from `components.test.ts` at its size bar, and it is the file `glyphs.ts`'s docstring has
 * cited all along for the width ban — the reference was stale until this suite existed. The rule
 * the module states: a glyph is one terminal column, wide/fullwidth/emoji are banned, and an
 * East-Asian *ambiguous* glyph is allowed because a CJK-width profile draws it two columns and the
 * vocabulary is not limited to narrow ones. So the cases hold the widths *and* state the class,
 * which is what fails on a hand-copied wide arrow rather than only on a missing constant.
 */

import { beforeEach, describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { eastAsianWidthType } from "get-east-asian-width";
import { clearChips } from "../../../../../test/helpers/chips.ts";
import {
	ARROW,
	chipRows,
	GLYPH_SPECS,
	GLYPH_SEQUENCES,
	GLYPHS,
	MODE_GLYPHS,
	SEPARATORS,
	setChip,
	STATUS_KEYS,
} from "./glyphs.ts";

describe("GLYPHS", () => {
	test("every glyph is exactly one visible column", () => {
		for (const [name, glyph] of Object.entries(GLYPHS)) {
			expect(visibleWidth(glyph), name).toBe(1);
		}
	});

	test("no glyph is wide or fullwidth, so none is a fixed two columns", () => {
		const wide = new Set(["wide", "fullwidth"]);
		for (const [name, glyph] of Object.entries(GLYPHS)) {
			expect(wide.has(eastAsianWidthType(glyph.codePointAt(0) ?? 0)), `${name}=${glyph}`).toBe(false);
		}
	});

	test("glyphs are distinct, so chips stay distinguishable", () => {
		const values = Object.values(GLYPHS);
		expect(new Set(values).size).toBe(values.length);
	});
});

describe("GLYPH_SPECS", () => {
	/** The names the two tables share, and each record's literal. */
	const specs = Object.entries(GLYPH_SPECS) as [keyof typeof GLYPHS, (typeof GLYPH_SPECS)[keyof typeof GLYPHS]][];

	test("records every glyph and nothing else", () => {
		expect(specs.map(([name]) => name as string).sort()).toEqual(Object.keys(GLYPHS).sort());
	});

	test("a record's width class is the class the character measures as", () => {
		// The module's rule as data: a glyph added with a copied `neutral` fails here rather
		// than in a CJK-width profile nobody ran. A wide or fullwidth class is refused by the
		// glyph test above, so this one holds the two tables together.
		for (const [name, facts] of specs) {
			const measured = eastAsianWidthType(GLYPHS[name].codePointAt(0) ?? 0);
			expect(facts.width as string, `${name}=${GLYPHS[name]}`).toBe(measured);
		}
	});

	test("each glyph says one thing, and no two say the same", () => {
		// A test on the literals cannot see a duplicate meaning: `⏵` and `▶` were distinct
		// characters that both said "go". The record makes that collision a red case.
		const said = specs.map(([, facts]) => facts.says);
		expect(new Set(said).size).toBe(said.length);
	});

	test("declares the second jobs this tree draws", () => {
		// The tokens segment spells `↑42k ↓8k` and the item separator is `·`; a record that
		// does not say so is a vocabulary a reader cannot check.
		expect(GLYPH_SPECS.update.also).toContain("input tokens");
		expect(GLYPH_SPECS.hintDown.also).toContain("output tokens");
		expect(GLYPH_SPECS.changed.also).toContain("separator");
	});

	test("every ink is one of the three classes", () => {
		const inks = new Set(specs.map(([, facts]) => facts.ink));
		expect([...inks].every((ink) => ink === "solid" || ink === "outline" || ink === "line")).toBe(true);
	});

	test("a sequence's frames are one column each, so a row does not jump", () => {
		for (const [name, sequence] of Object.entries(GLYPH_SEQUENCES)) {
			expect(sequence.frames.length, name).toBeGreaterThan(1);
			for (const frame of sequence.frames) expect(visibleWidth(frame), `${name}=${frame}`).toBe(1);
		}
	});
});

describe("MODE_GLYPHS", () => {
	test("draws one mode per glyph, and no mode re-types a literal", () => {
		expect(Object.values(MODE_GLYPHS)).toEqual([GLYPHS.autoMode, GLYPHS.plan, GLYPHS.lead]);
		expect(new Set(Object.values(MODE_GLYPHS)).size).toBe(3);
	});

	test("keeps the seat a solid mark, so it reads at a glance like the resting default", () => {
		expect(GLYPH_SPECS.lead.ink).toBe("solid");
		expect(GLYPH_SPECS.autoMode.ink).toBe("solid");
	});
});

describe("SEPARATORS", () => {
	test("the item separator is three columns wide", () => {
		expect(visibleWidth(SEPARATORS.item)).toBe(3);
	});

	test("the arrow separator is three columns wide, and the arrow itself one", () => {
		// `→` is one literal in two jobs (#739): a join between two states, and a lead with no
		// left-hand state (`→ clear list`), where the call site keeps its own spacing. Both widths
		// are held here, so a hand-copied `⇒` or `»` fails on the glyph rather than on a missing
		// constant — and a literal re-typed somewhere is the drift this replaced.
		expect(visibleWidth(SEPARATORS.arrow)).toBe(3);
		expect(visibleWidth(ARROW)).toBe(1);
	});

	test("the arrow is ambiguous-width, which this vocabulary allows", () => {
		// The module's rule, stated rather than inferred: a wide or fullwidth glyph is banned, and
		// an East-Asian *ambiguous* one is allowed — `▸`, `⊚` and `›` are that class already. U+2192
		// is 1 column by default and 2 under a CJK-width profile, the same trade every glyph here
		// makes, so the case asserts the class rather than only the number above.
		expect(eastAsianWidthType(ARROW.codePointAt(0) ?? 0)).toBe("ambiguous");
	});

	test("the arrow's join is the separator a call subject already drew", () => {
		// The refactor is text-preserving: a subject built from the constant is byte-identical to
		// the literal ten sites used to hand-type, so a later grep can trust the constant instead
		// of re-reading each call site.
		expect(`billing-core${SEPARATORS.arrow}#12`).toBe("billing-core → #12");
		expect(`start${SEPARATORS.arrow}${"npm test"}`).toBe("start → npm test");
		expect(`${ARROW} clear list`).toBe("→ clear list");
	});
});

/** A target that draws nothing, and the writes it was asked for: the record is what is under test. */
function recorder(): { target: { setStatus(key: string, text: string | undefined): void }; calls: string[] } {
	const calls: string[] = [];
	return {
		calls,
		target: {
			setStatus: (key, text) => {
				calls.push(`${key}=${text ?? ""}`);
			},
		},
	};
}

describe("the chip surface", () => {
	// The record is one per process, so a key another suite left up would keep this row priced after a clear.
	beforeEach(() => clearChips());
	test("a chip is up while its key holds text, and down when it is cleared", () => {
		const { target, calls } = recorder();
		try {
			setChip(target, STATUS_KEYS.planMode, `${GLYPHS.plan} plan`);
			expect(chipRows()).toBe(1);
			setChip(target, STATUS_KEYS.planMode, undefined);
			expect(chipRows()).toBe(0);
			// The value reaches the host unchanged: the record is a second fact, never a rewrite.
			expect(calls).toEqual([`plan-mode=${GLYPHS.plan} plan`, "plan-mode="]);
		} finally {
			setChip(target, STATUS_KEYS.planMode, undefined);
		}
	});

	test("two chips are still one row, and one clearing leaves the row up", () => {
		// Pi folds every extension status into one row, so a count would ask the dock for rows the
		// host never draws — the price is a question, not a sum (#1401).
		const { target } = recorder();
		try {
			setChip(target, STATUS_KEYS.planMode, "plan");
			setChip(target, STATUS_KEYS.jobs, "▸ 2");
			expect(chipRows()).toBe(1);
			setChip(target, STATUS_KEYS.planMode, undefined);
			expect(chipRows()).toBe(1);
			setChip(target, STATUS_KEYS.jobs, undefined);
			expect(chipRows()).toBe(0);
		} finally {
			setChip(target, STATUS_KEYS.planMode, undefined);
			setChip(target, STATUS_KEYS.jobs, undefined);
		}
	});

	test("a host that cannot draw the chip leaves no row claimed", () => {
		// A session shutting down has no UI left: the chip is gone, so the row it would have spent is.
		const { target } = recorder();
		setChip(target, STATUS_KEYS.wechat, "wechat");
		expect(chipRows()).toBe(1);
		setChip(undefined, STATUS_KEYS.wechat, undefined);
		expect(chipRows()).toBe(0);
	});

	test("a write the host refuses publishes nothing", () => {
		const throwing = {
			setStatus: (): void => {
				throw new Error("no ui");
			},
		};
		setChip(throwing, STATUS_KEYS.rewind, "↺ 2");
		expect(chipRows()).toBe(0);
	});
});
