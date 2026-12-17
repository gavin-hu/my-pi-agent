/**
 * Storing a comment draft through the page's draft route, carried from the retired browser suite
 * `web-drafts.test.ts`. Imports no boot helper, so it runs in the gate without Chrome.
 */

import { describe, expect, test } from "bun:test";
import { storeDraft } from "./web-draft.ts";

/** Let the fire-and-forget write reach its `then`, and its `catch` if it throws. */
async function flushed(): Promise<void> {
	for (let tick = 0; tick < 5; tick += 1) await Promise.resolve();
}

describe("storing a draft", () => {
	/** A page that may write, recording what it posts and what it says. */
	function page() {
		const posts: Array<{ url: string; body: unknown }> = [];
		const said: string[] = [];
		let answer: { ok: boolean; body: unknown } = { ok: true, body: { ok: true } };
		const deps = {
			writable: () => true,
			base: () => "/plan/a",
			token: () => "tok",
			setStatus: (text: string) => said.push(text),
			post: async (url: string, body: unknown) => {
				posts.push({ url, body });
				return answer;
			},
		};
		return { deps, posts, said, fail: (body: unknown) => (answer = { ok: false, body }) };
	}

	test("posts one note per add to the draft route, and stays quiet when it lands", async () => {
		const held = page();
		const note = { at: "2026-12-09T10:00:00.000Z", section: "steps", text: "half written" };

		storeDraft(held.deps, note);
		await flushed();

		expect(held.posts).toEqual([{ url: "/plan/a/api/draft?token=tok", body: { note } }]);
		expect(held.said).toEqual([]);
	});

	test("says the tab is keeping it when the server refuses, and keeps it anyway", async () => {
		const held = page();
		held.fail({ error: "The plan changed while you were reading it." });

		storeDraft(held.deps, { at: "2026-12-09T10:00:00.000Z", section: "steps", text: "half written" });
		await flushed();

		// A refusal costs the other surface's view of the note, never the note: it still rides the round.
		expect(held.said.at(-1)).toContain("The note is in this tab only: The plan changed");
	});

	test("a viewer, or a review that has ended, writes nothing", async () => {
		const held = page();
		storeDraft({ ...held.deps, writable: () => false }, { at: "", section: "steps", text: "x" });
		await flushed();

		expect(held.posts).toEqual([]);
	});
});
