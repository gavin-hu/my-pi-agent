/**
 * The glyph vocabulary's own gate: one column per mark, one literal per mark,
 * one meaning per mark, and the status-chip facts the dock's row budget reads.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { chipRows, expandHint, GLYPH_SEQUENCES, GLYPHS, GLYPH_SPECS, MODE_GLYPHS, setChip } from "./glyphs.ts";

const theme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

const names = Object.keys(GLYPHS) as (keyof typeof GLYPHS)[];

describe("GLYPHS", () => {
	test("gives every mark one terminal column", () => {
		for (const name of names) {
			expect(visibleWidth(GLYPHS[name]), name).toBe(1);
		}
	});

	test("gives every mark its own literal, declaring a shared job in `also`", () => {
		const seen = new Map<string, string>();
		for (const name of names) {
			const literal = GLYPHS[name];
			const owner = seen.get(literal);
			expect(owner, `${name} repeats ${owner}'s literal ${literal}`).toBeUndefined();
			seen.set(literal, name);
		}
	});

	test("records every mark exactly once, with one meaning", () => {
		expect(Object.keys(GLYPH_SPECS).sort()).toEqual([...names].sort());
		const said = new Map<string, string>();
		for (const name of names) {
			const says = GLYPH_SPECS[name].says;
			expect(says.length, name).toBeGreaterThan(0);
			const owner = said.get(says);
			expect(owner, `${name} says the same as ${owner}`).toBeUndefined();
			said.set(says, name);
		}
	});

	test("keeps the recorded width class against the literal's own class", () => {
		for (const name of names) {
			const spec = GLYPH_SPECS[name];
			const literal = GLYPHS[name];
			// `narrow` is the ASCII class the record also flags; an ASCII literal is never ambiguous.
			if (spec.width === "narrow") {
				expect(literal.charCodeAt(0), name).toBeLessThan(0x80);
				expect(spec.ascii, name).toBe(true);
			} else {
				expect(spec.ascii, name).toBeUndefined();
			}
			if (spec.width === "ambiguous") {
				expect(literal.charCodeAt(0), name).toBeGreaterThan(0x7f);
			}
		}
	});

	test("declares a shared job without claiming another mark's meaning", () => {
		const meanings = new Set(names.map((name) => GLYPH_SPECS[name].says));
		for (const name of names) {
			const spec = GLYPH_SPECS[name];
			for (const job of spec.also ?? []) {
				expect(job.length, name).toBeGreaterThan(0);
				expect(job, name).not.toBe(spec.says);
				expect(meanings.has(job), `${name}'s also-job "${job}" is another mark's meaning`).toBe(false);
			}
		}
	});
});

describe("GLYPH_SEQUENCES", () => {
	test("keeps every spinner frame one column and distinct", () => {
		const { frames } = GLYPH_SEQUENCES.spinner;
		expect(frames.length).toBeGreaterThan(1);
		expect(new Set(frames).size).toBe(frames.length);
		for (const frame of frames) expect(visibleWidth(frame)).toBe(1);
	});
});

describe("MODE_GLYPHS", () => {
	test("gives each session mode its own silhouette", () => {
		const modes = Object.values(MODE_GLYPHS);
		expect(modes).toHaveLength(3);
		expect(new Set(modes).size).toBe(3);
	});
});

describe("expandHint", () => {
	test("reads as an expand affordance whether or not a binding is known", () => {
		const hint = expandHint(theme);
		expect(hint.startsWith("(")).toBe(true);
		expect(hint.endsWith(")")).toBe(true);
		expect(hint).toContain("to expand");
	});
});

describe("setChip", () => {
	test("records a live key so the dock charges one row however many chips are up", () => {
		const written: [string, string | undefined][] = [];
		const target = { setStatus: (key: string, value: string | undefined) => written.push([key, value]) };
		const key = "glyphs-test-chip";
		try {
			setChip(target, key, "x");
			expect(written).toEqual([[key, "x"]]);
			expect(chipRows()).toBe(1);
			setChip(target, key, undefined);
			expect(written).toEqual([
				[key, "x"],
				[key, undefined],
			]);
			expect(chipRows()).toBe(0);
		} finally {
			setChip(undefined, key, undefined);
		}
	});

	test("records nothing when the host refuses the write", () => {
		const key = "glyphs-test-refused";
		const target = {
			setStatus: () => {
				throw new Error("no status line");
			},
		};
		try {
			setChip(target, key, "x");
			expect(chipRows()).toBe(0);
		} finally {
			setChip(undefined, key, undefined);
		}
	});

	test("drops the claim even when the host refuses the clear", () => {
		const key = "glyphs-test-refused-clear";
		const writable = { setStatus: () => {} };
		const refusing = {
			setStatus: () => {
				throw new Error("status line gone");
			},
		};
		try {
			setChip(writable, key, "x");
			expect(chipRows()).toBe(1);
			setChip(refusing, key, undefined);
			expect(chipRows()).toBe(0);
		} finally {
			setChip(undefined, key, undefined);
		}
	});
});
