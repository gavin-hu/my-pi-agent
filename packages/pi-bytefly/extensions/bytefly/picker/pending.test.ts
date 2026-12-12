/**
 * The pending list and the sentences built from it: the confirm's body, the notice a
 * refused confirm leaves, and the outcome the panel's command reads.
 *
 * The wording has one home because five surfaces name the same change: a row, the
 * header, the pane, the confirm and the notice. A test here is a test of what the user
 * reads, not of a string a screen happened to build.
 */

import { describe, expect, test } from "bun:test";
import { homedir } from "node:os";
import { join } from "node:path";
import {
	applyPending,
	pendingBody,
	pendingLine,
	pendingChangesNotice,
	pendingSummary,
	pendingTransition,
	withPending,
	writeFileLabel,
	type PendingWrite,
} from "./pending.ts";

const write = (overrides: Partial<PendingWrite> = {}): PendingWrite => ({
	key: "auto:/agent/extensions/plan/index.ts",
	section: "extensions",
	label: "plan",
	scope: "project",
	file: ".pi/settings.json",
	from: "on",
	to: "off",
	...overrides,
});

describe("the file a write landed in", () => {
	test("names a project write relative to the repository that owns it", () => {
		expect(writeFileLabel("project", "/repo/.pi/settings.json", "/repo")).toBe(".pi/settings.json");
	});

	test("shortens a global write rather than printing a home directory", () => {
		expect(writeFileLabel("global", join(homedir(), ".pi/bytefly.json"), "/repo")).toBe("~/.pi/bytefly.json");
	});

	test("keeps an absolute path when it sits outside the root, rather than a row of `..`", () => {
		expect(writeFileLabel("project", "/elsewhere/.pi/settings.json", "/repo")).not.toContain("..");
	});
});

describe("the list of unapplied changes", () => {
	test("keeps the order the changes were made in", () => {
		const first = write({ key: "a", label: "alpha" });
		const second = write({ key: "b", label: "beta" });

		expect(withPending(withPending([], first), second).map((entry) => entry.label)).toEqual(["alpha", "beta"]);
	});

	test("replaces a second change to the same row instead of naming a value that never reached the file", () => {
		const first = write({ from: "off", to: "on" });
		const second = write({ from: "on", to: "auto" });

		expect(withPending([first], second).map((entry) => `${entry.from}→${entry.to}`)).toEqual(["on→auto"]);
	});

	test("cancels when the row goes back where its record says it started, so Space twice is an undo", () => {
		const first = write({ from: "off", to: "on" });
		const back = write({ from: "on", to: "off" });

		expect(withPending([first], back)).toEqual([]);
	});

	test("treats the same key in another section as another row", () => {
		const resource = write({ key: "theme", section: "extensions" });
		const setting = write({ key: "theme", section: "settings" });

		expect(withPending([resource], setting).map((entry) => entry.section)).toEqual(["extensions", "settings"]);
	});
});

describe("what the screen says about a write", () => {
	test("lists one change with the file and the scope it landed in", () => {
		expect(pendingLine(write())).toBe("plan on → off · .pi/settings.json (Project)");
		expect(pendingLine(write({ scope: "global" }))).toContain("(Global)");
	});

	test("gives the confirm one line per change", () => {
		const body = pendingBody([write(), write({ key: "theme", section: "settings", label: "Theme" })]);

		expect(body.split("\n")).toHaveLength(2);
	});

	test("names the values a refusal left unapplied, and the one command that applies them", () => {
		expect(pendingChangesNotice([write()])).toBe("bytefly: 1 change saved (plan off); /reload to apply");
		expect(pendingChangesNotice([write(), write({ label: "Theme", to: "bytefly-light" })])).toBe(
			"bytefly: 2 changes saved (plan off, Theme bytefly-light); /reload to apply",
		);
	});

	test("states the focused row's change as a transition, with the summary naming what it names", () => {
		expect(pendingTransition(write())).toBe("Pending on → off, saved, not applied");
		expect(pendingSummary([write({ label: "plan", to: "off" })])).toBe("plan off");
	});
});

describe("closing the screen", () => {
	const closed = async (writes: readonly PendingWrite[], confirmed: boolean) => {
		const seen: { question: string; body: string }[] = [];
		const notices: string[] = [];
		let applied = 0;
		const outcome = await applyPending({
			writes,
			confirm: async (question, body) => {
				seen.push({ question, body });
				return confirmed;
			},
			notify: (message) => notices.push(message),
			markApplied: () => {
				applied += 1;
			},
		});
		return { outcome, seen, notices, applied };
	};

	test("asks nothing when no write is waiting", async () => {
		const run = await closed([], true);

		expect(run.outcome).toBe("nothing");
		expect(run.seen).toEqual([]);
		expect(run.notices).toEqual([]);
	});

	test("names every write and its file in the question, and empties the list when confirmed", async () => {
		const run = await closed([write(), write({ key: "theme", section: "settings", label: "Theme" })], true);

		expect(run.outcome).toBe("applied");
		expect(run.seen[0]?.question).toBe("Reload to apply 2 changes?");
		expect(run.seen[0]?.body.split("\n")).toHaveLength(2);
		expect(run.applied).toBe(1);
		expect(run.notices).toEqual([]);
	});

	test("keeps the list and leaves a notice naming the writes when refused", async () => {
		const run = await closed([write()], false);

		expect(run.outcome).toBe("kept");
		expect(run.applied).toBe(0);
		expect(run.notices).toEqual(["bytefly: 1 change saved (plan off); /reload to apply"]);
	});
});
