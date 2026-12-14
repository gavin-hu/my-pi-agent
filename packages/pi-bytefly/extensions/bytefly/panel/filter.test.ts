/**
 * The filter: what a query reaches on a resource row and on a setting, and whether
 * anything is narrowed at all.
 *
 * The query carries the lens the attention key used to be — a row's verdict word and
 * a setting's origin are matched as text — so these are the cases `!` would have had.
 */

import { describe, expect, test } from "bun:test";
import { enabledItem, findRow, textModel } from "../../../../../test/helpers/fixtures/panel.ts";
import { settingView, settingsSnapshot } from "../../../../../test/helpers/fixtures/settings.ts";
import { isFiltering, NO_FILTER, rowMatches, settingMatches, type PanelFilter } from "./filter.ts";

const filter = (overrides: Partial<PanelFilter> = {}): PanelFilter => ({ ...NO_FILTER, ...overrides });

describe("filtering resource rows", () => {
	const model = textModel();
	const plan = findRow(model, "plan");
	const memory = findRow(model, "memory");

	test("matches the name and the path", () => {
		expect(rowMatches(plan, filter({ query: "pl" }))).toBe(true);
		expect(rowMatches(plan, filter({ query: "PLAN" }))).toBe(true);
		expect(rowMatches(plan, filter({ query: "index.ts" }))).toBe(true);
		expect(rowMatches(plan, filter({ query: "npm" }))).toBe(true);
		expect(rowMatches(plan, filter({ query: "nothing-like-this" }))).toBe(false);
	});

	test("reaches a row's verdict word, which is the lens the attention key was", () => {
		// `memory` is off in the fixture, and `off` is the verdict its row prints.
		expect(rowMatches(memory, filter({ query: "off" }))).toBe(true);
		expect(rowMatches(plan, filter({ query: "off" }))).toBe(false);
	});

	test("reaches a skill's own verdict", () => {
		const hidden = {
			key: "auto:/agent/skills/pdf/SKILL.md",
			item: enabledItem("pdf"),
			label: "pdf",
			group: "auto",
			skill: { name: "pdf", description: "Extract text from PDFs.", modelHidden: true },
		};

		expect(rowMatches(hidden, filter({ query: "hidden" }))).toBe(true);
	});

	test("reaches a skill's own description", () => {
		const row = {
			key: "auto:/agent/skills/pdf/SKILL.md",
			item: enabledItem("pdf"),
			label: "pdf",
			group: "auto",
			skill: { name: "pdf", description: "Extract text and tables from PDF files.", modelHidden: false },
		};

		expect(rowMatches(row, filter({ query: "tables" }))).toBe(true);
	});
});

describe("filtering settings rows", () => {
	const snapshot = settingsSnapshot({ app: { theme: "bytefly-dark" } });

	test("matches the label, the id, and the value", () => {
		const theme = settingView(snapshot, "global", "theme");

		expect(settingMatches(theme, filter({ query: "theme" }))).toBe(true);
		expect(settingMatches(theme, filter({ query: "bytefly-dark" }))).toBe(true);
		expect(settingMatches(theme, filter({ query: "zzz" }))).toBe(false);
	});

	test("reaches the origin a value came from", () => {
		const theme = settingView(snapshot, "global", "theme");

		// Whatever origin this row reports, its own word finds it, and the other origins do not.
		expect(settingMatches(theme, filter({ query: theme.origin }))).toBe(true);
		expect(settingMatches(theme, filter({ query: "inherited" }))).toBe(theme.origin === "inherited");
	});

	test("reaches the heading's qualifier, which the row itself does not carry", () => {
		const plan = settingView(snapshot, "global", "board.wip.plan");

		// The word is the heading's: the rows come back looking found but unmarked, with the
		// heading above them saying why, which is the trade for making the lens work at all.
		expect(settingMatches(plan, filter({ query: "not installed" }), "not installed")).toBe(true);
		expect(settingMatches(plan, filter({ query: "not installed" }))).toBe(false);
	});
});

describe("saying that a filter is on", () => {
	test("reports nothing narrowed for the empty filter", () => {
		expect(isFiltering(NO_FILTER)).toBe(false);
		expect(isFiltering(filter({ query: "  " }))).toBe(false);
	});

	test("reports a query, trimmed or not, as narrowed", () => {
		expect(isFiltering(filter({ query: " workt " }))).toBe(true);
	});
});
