/**
 * The rows only Global writes: what the catalogue marks, what the row draws, what the
 * fact block names, and what the runtime refuses.
 *
 * Three suites grew a case each when Currency joined the two app rows, and
 * `settings-runtime.test.ts` was already at the suite bar, so the capability they share is
 * its own suite — `settings-root.test.ts` exists for the same reason.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { buildPanel, focusPanel, selectedLine } from "../../../../../test/helpers/fixtures/panel.ts";
import { makeStore } from "../../../../../test/helpers/fixtures/picker.ts";
import {
	fakeSettingsSurface,
	documentFor,
	settingDescriptor,
	settingView,
	settingsSnapshot,
} from "../../../../../test/helpers/fixtures/settings.ts";
import { settle } from "../../../../../test/helpers/process.ts";
import { settingViews } from "./settings.ts";
import { createSettingsRuntime } from "./settings-runtime.ts";
import { readScope, scopeRecordPath, writeScope } from "./scope-memory.ts";
import { factRows } from "./tui/facts.ts";
import { openingScope } from "../picker/runtime.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const PATHS = { scope: "project" as const, cwd: "/proj", agentDir: "/agent" };
/** The three personal-file rows: the two app rows, and the currency that prices the footer. */
const PERSONAL = ["byteflyUi", "theme", "price.currency.code"];

describe("the rows only Global writes", () => {
	test("marks them read-only outside Global, and no other row", () => {
		const global = settingViews(settingsSnapshot(), "global");
		const project = settingViews(settingsSnapshot(), "project");
		const readOnly = (views: typeof global, id: string): boolean | undefined =>
			views.find((entry) => entry.id === id)?.readOnly;

		// A `bytefly.json` row Project may write stays writable, so the flag is what refuses
		// the currency, not its source.
		for (const id of PERSONAL) {
			expect(readOnly(global, id), id).toBe(false);
			expect(readOnly(project, id), id).toBe(true);
		}
		expect(readOnly(project, "notify.enabled")).toBe(false);
	});

	test("tags the Currency row in Project scope, and a Space there changes nothing", async () => {
		const base = fakeSettingsSurface({ global: { price: { currency: { code: "CNY" } } } });
		const { component } = buildPanel({ items: [], section: "settings", settings: base.surface });

		// The screen opens on Project in a trusted project, where this row cannot be written.
		component.render(80);
		focusPanel(component, "Currency");
		expect(selectedLine(component)).toContain("CNY (¥) · Global");

		component.handleInput(" ");
		await settle();
		await settle();
		expect(base.changes).toEqual([]);
	});

	test("tags the Theme row too, and a narrow terminal drops the tag rather than the value", () => {
		const { component } = buildPanel({ items: [], section: "settings", themes: ["system", "bytefly-dark"] });
		const text = component.render(80).join("\n");

		expect(text).toContain("system · Global");

		const narrow = component.render(40);
		expect(narrow.find((line) => line.includes("Theme")) ?? "").toContain("system");
		expect(narrow.join("\n")).not.toContain("· Global");
		// The directory every write lands under is still named, in the fact block.
		expect(narrow.join("\n")).toContain("Writes");
	});

	test("names the personal file rather than a project one in the fact block", () => {
		const lines = factRows({
			width: 200,
			section: "settings",
			setting: settingView(settingsSnapshot(), "project", "price.currency.code"),
			paths: PATHS,
		})
			.map((line) => (typeof line === "string" ? line : line.text))
			.join("\n");

		expect(lines).toContain("Global only");
		expect(lines).toContain(join("/agent", "bytefly.json"));
	});

	test("refuses a Project write from every path, and writes nothing", async () => {
		const agentDir = temps.track(tempDir("bytefly-scope-agent-"));
		const cwd = temps.track(tempDir("bytefly-scope-cwd-"));
		const store = makeStore({ trusted: true });
		const notices: string[] = [];
		const runtime = createSettingsRuntime({
			stores: { global: store.store, project: store.store },
			cwd,
			agentDir,
			trusted: true,
			onError: (message) => notices.push(message),
		});
		const globalPath = join(agentDir, "bytefly.json");
		const projectPath = join(cwd, ".pi", "bytefly.json");

		for (const attempt of [
			() => runtime.change("project", "price.currency.code"),
			() => runtime.setValue("project", "price.currency.code", "USD"),
			() => runtime.reset("project", "price.currency.code"),
		]) {
			await attempt();
			expect(notices.at(-1)).toBe("Currency is a Global setting.");
		}

		// Nothing was written on either side: the refusal is a refusal, not a quiet write to
		// the personal file.
		expect(existsSync(globalPath) || existsSync(projectPath)).toBe(false);
		expect(runtime.isDirty()).toBe(false);
	});
});

/**
 * The row that outranks a Global value: both documents state the leaf with different values, so
 * the edit the reader just made in Global is the one the board keeps ignoring.
 *
 * The block is two lines at every width, and the second one has three claimants — a pending write,
 * this shadow, then the description — so each case below states which one it expects to win.
 */
describe("a leaf both documents state", () => {
	const doc = (id: string, value: unknown): Record<string, unknown> => documentFor(settingDescriptor(id), value);
	const rows = (id: string, global: Record<string, unknown>, project: Record<string, unknown>, width = 200): string =>
		factRows({
			width,
			section: "settings",
			setting: settingView(settingsSnapshot({ global, project }), "project", id),
			paths: PATHS,
		})
			.map((line) => (typeof line === "string" ? line : line.text))
			.join("\n");

	test("names the file it outranks, under a Stored in that still names the winner", () => {
		const text = rows("board.wip.plan", doc("board.wip.plan", 4), doc("board.wip.plan", 5));

		expect(text).toContain(`Stored in  Project \u00b7 ${join("/proj", ".pi", "bytefly.json")}`);
		expect(text).toContain(`Shadowed   Global \u00b7 ${join("/agent", "bytefly.json")}`);
		// The description is what the fact gives way to, so the row is not three lines by accident.
		expect(text).not.toContain("About");
	});

	test("says nothing when the documents agree: one fact written twice", () => {
		const text = rows("board.wip.plan", doc("board.wip.plan", 4), doc("board.wip.plan", 4));

		expect(text).toContain("About");
		expect(text).not.toContain("Shadowed");
	});

	test("says Replaced for a list, which the project states whole", () => {
		const text = rows("team.teammates", doc("team.teammates", ["gavin"]), doc("team.teammates", []));

		expect(text).toContain(`Replaced   Global \u00b7 ${join("/agent", "bytefly.json")} (whole list)`);
	});

	test("keeps a Global-only row Global only, even when a project copy states it", () => {
		const text = rows("price.currency.code", doc("price.currency.code", "CNY"), doc("price.currency.code", "USD"));

		expect(text).toContain("Global only");
		expect(text).not.toContain("Shadowed");
	});

	test("keeps the file's own name when the frame narrows", () => {
		const text = rows("board.wip.plan", doc("board.wip.plan", 4), doc("board.wip.plan", 5), 40);

		expect(text).toContain("Shadowed");
		expect(text).toContain("bytefly.json");
	});

	test("lets a write waiting for the reload keep the line it already owned", () => {
		const snapshot = settingsSnapshot({
			global: doc("board.wip.plan", 4),
			project: doc("board.wip.plan", 5),
		});
		const text = factRows({
			width: 200,
			section: "settings",
			setting: settingView(snapshot, "project", "board.wip.plan"),
			pending: {
				key: "board.wip.plan",
				section: "settings",
				label: "Plan limit",
				scope: "project",
				file: ".pi/bytefly.json",
				from: "4",
				to: "5",
			},
			paths: PATHS,
		})
			.map((line) => (typeof line === "string" ? line : line.text))
			.join("\n");

		expect(text).toContain("Pending");
		expect(text).not.toContain("Shadowed");
	});

	test("names the winner once the project leaf is gone", () => {
		const after = settingsSnapshot({ global: doc("board.wip.plan", 4) });
		const view = settingView(after, "project", "board.wip.plan");

		expect(view.origin).toBe("inherited");
		expect(view.shadow).toBe(false);
		expect(rows("board.wip.plan", doc("board.wip.plan", 4), {})).toContain(
			`Inherited from Global \u00b7 ${join("/agent", "bytefly.json")}`,
		);
	});
});

/**
 * The record the screen keeps between invocations, and the rule that reads it back.
 *
 * Its home is not either `bytefly.json`: both are the documents the scope chooses, so
 * keeping the choice there would make the flip a variable that changes its own meaning.
 */
describe("the scope record", () => {
	test("round-trips through the agent dir's own file, and names it", () => {
		const agentDir = temps.track(tempDir("bytefly-scope-record-"));

		expect(readScope(agentDir)).toBeUndefined();
		writeScope(agentDir, "global");
		expect(readScope(agentDir)).toBe("global");
		expect(scopeRecordPath(agentDir)).toBe(join(agentDir, "bytefly", "panel.json"));
		expect(existsSync(join(agentDir, "bytefly.json"))).toBe(false);

		writeScope(agentDir, "project");
		expect(readScope(agentDir)).toBe("project");
	});

	test("answers undefined for a record it did not write", () => {
		const agentDir = temps.track(tempDir("bytefly-scope-bad-"));
		const path = scopeRecordPath(agentDir);
		mkdirSync(join(agentDir, "bytefly"), { recursive: true });

		for (const contents of ["not json", '{"scope":"elsewhere"}', '{"scope":3}', "{}"]) {
			writeFileSync(path, contents);
			expect({ contents, scope: readScope(agentDir) }).toEqual({ contents, scope: undefined });
		}
	});

	test("does not throw when the agent dir cannot be written", () => {
		// A file where the folder should be: the write has nowhere to land.
		const agentDir = temps.track(tempDir("bytefly-scope-readonly-"));
		writeFileSync(join(agentDir, "bytefly"), "");

		expect(() => writeScope(agentDir, "global")).not.toThrow();
		expect(readScope(agentDir)).toBeUndefined();
	});

	test("trust outranks the record, and a first run takes the default", () => {
		expect(openingScope("global", true)).toBe("global");
		expect(openingScope("project", true)).toBe("project");
		expect(openingScope(undefined, true)).toBe("project");
		expect(openingScope("project", false)).toBe("global");
		expect(openingScope(undefined, false)).toBe("global");
	});
});
