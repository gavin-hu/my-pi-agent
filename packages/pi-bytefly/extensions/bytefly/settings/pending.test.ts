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
	key: "notify.turnFinished",
	label: "When a turn ends",
	scope: "project",
	file: ".pi/bytefly.json",
	from: "Off",
	to: "On",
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
		const first = write({ from: "Off", to: "On" });
		const second = write({ from: "On", to: "system" });

		expect(withPending([first], second).map((entry) => `${entry.from}→${entry.to}`)).toEqual(["On→system"]);
	});

	test("cancels when the row goes back where its record says it started, so Space twice is an undo", () => {
		const first = write({ from: "Off", to: "On" });
		const back = write({ from: "On", to: "Off" });

		expect(withPending([first], back)).toEqual([]);
	});

	test("treats the same key in another scope as another row", () => {
		const global = write({ key: "theme", scope: "global" });
		const project = write({ key: "theme", scope: "project" });

		expect(withPending([global], project).map((entry) => entry.scope)).toEqual(["global", "project"]);
	});
});

describe("what the screen says about a write", () => {
	test("lists one change with the file and the scope it landed in", () => {
		expect(pendingLine(write())).toBe("When a turn ends Off → On · .pi/bytefly.json (Project)");
		expect(pendingLine(write({ scope: "global" }))).toContain("(Global)");
	});

	test("gives the confirm one line per change", () => {
		const body = pendingBody([write(), write({ key: "theme", scope: "global", label: "Theme" })]);

		expect(body.split("\n")).toHaveLength(2);
	});

	test("names the values a refusal left unapplied, and the one command that applies them", () => {
		expect(pendingChangesNotice([write()])).toBe("bytefly: 1 change saved (When a turn ends On); /reload to apply");
		expect(
			pendingChangesNotice([write(), write({ label: "Theme", key: "theme", scope: "global", to: "bytefly-warm" })]),
		).toBe("bytefly: 2 changes saved (When a turn ends On, Theme bytefly-warm); /reload to apply");
	});

	test("states the focused row's change as a transition, naming its scope", () => {
		expect(pendingTransition(write())).toBe("Pending Project Off → On, saved, not applied");
		expect(pendingTransition(write({ scope: "global" }))).toBe("Pending Global Off → On, saved, not applied");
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
		const run = await closed([write(), write({ key: "theme", scope: "global", label: "Theme" })], true);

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
		expect(run.notices).toEqual(["bytefly: 1 change saved (When a turn ends On); /reload to apply"]);
	});
});
