/**
 * The review's path to the plan file: the poll that notices it changing under an open page.
 *
 * A review owns the page, not the file, so a rewrite by a person, another tool or the model has to
 * reach every open tab — and exactly once. These cases drive the watch with a store that answers by
 * hand: no socket, no browser, and no timer of its own.
 */

import { describe, expect, test } from "bun:test";
import { LEDGER_SCHEMA, renderLedger } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import type { StoredPlan } from "../plans.ts";
import { planWatch } from "./web-write.ts";

const plan = (content: string): StoredPlan => ({
	path: "/repo/plan.md",
	relativePath: "~/.pi/agent/plans/x/plan.md",
	content,
	bytes: content.length,
});

/** One watch over a file the case rewrites, recording the revisions it announced. */
function harness(initial: string) {
	let file: StoredPlan | undefined = plan(initial);
	const announced: string[] = [];
	const watch = planWatch({
		read: async () => file,
		announce: (rev) => announced.push(rev),
		text: initial,
	});
	return {
		watch,
		announced,
		rewrite: (content: string) => {
			file = plan(content);
		},
		remove: () => {
			file = undefined;
		},
	};
}

describe("the plan watch", () => {
	test("adopts what a page load served, saying nothing", () => {
		// A load is not news: the page was sent this text, so announcing it would be a repaint of
		// what the reader is already looking at.
		const { watch, announced } = harness("# Plan\n\nA paragraph.\n");
		watch.adopt("# Plan\n\nA paragraph and more.\n");
		expect(watch.text()).toBe("# Plan\n\nA paragraph and more.\n");
		expect(announced).toEqual([]);
	});

	test("announces one revision for one edit, and nothing for the same file again", async () => {
		const { watch, announced, rewrite } = harness("# Plan\n\nA paragraph.\n");
		rewrite("# Plan\n\nA paragraph, rewritten.\n");

		await watch.check();
		expect(announced.length).toBe(1);
		await watch.check();
		await watch.check();
		expect(announced.length).toBe(1);
		expect(watch.text()).toBe("# Plan\n\nA paragraph, rewritten.\n");
	});

	test("compares the words, not the notes filed beside them", async () => {
		// A save writes the notes into the ledger: the review's own write must not read as a plan
		// change, or every saved note would repaint the page that sent it.
		const bare = "# Plan\n\nA paragraph.\n";
		const ledger = renderLedger({
			schema: LEDGER_SCHEMA,
			revision: 1,
			sections: {},
			deviations: [],
			notes: [{ at: "2026-12-09T10:00:00.000Z", section: "context", text: "a note" }],
		});
		const { watch, announced, rewrite } = harness(`${bare}\n\n${ledger}`);
		rewrite(`${bare}\n\n${ledger.replace('"revision": 1', '"revision": 2')}`);
		await watch.check();
		expect(announced).toEqual([]);
		expect(watch.text()).toBe(bare.trimEnd());
	});

	test("treats a deleted plan as no news, leaving the page what it rendered", async () => {
		const { watch, announced, remove } = harness("# Plan\n\nA paragraph.\n");
		remove();
		await watch.check();
		expect(announced).toEqual([]);
		expect(watch.text()).toBe("# Plan\n\nA paragraph.\n");
	});

	test("adopts a revision the page was just sent, so the next check is quiet", async () => {
		// A revival serves the page the model's new revision; the poll must not announce it again as
		// a change the page has not seen.
		const { watch, announced, rewrite } = harness("# Plan\n\nA paragraph.\n");
		const revision = "# Plan\n\nA paragraph, from the model.\n";
		rewrite(revision);
		watch.adopt(revision);
		await watch.check();
		expect(announced).toEqual([]);
	});
});
