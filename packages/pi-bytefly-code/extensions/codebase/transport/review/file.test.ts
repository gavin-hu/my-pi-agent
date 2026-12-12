/**
 * The whole-file mode on the page's own route: one address, one selection, one mode.
 *
 * This suite was the second document's route — a path, a view, a script, a way back — and it keeps
 * its name because a manifest row is not a line this branch may move, while its subject moves onto
 * the page the reader is already on: `?file=a.ts&whole` draws that file's text in the pane, with the
 * rail and the comparison around it, and the head naming the side it drew.
 *
 * The route decides three things a view cannot — whether the file is in this comparison at all,
 * whether a tree side stays inside the checkout, and what a side with no text answers — so the cases
 * here drive the handler over a stub reader whose text is a fixture.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeTempTracker } from "../../../../../../test/helpers/git.ts";
import { request, reply, reviewRoute, stubFile } from "../../../../../../test/helpers/review-route.ts";
import { comparisonOf } from "../../../../../../test/helpers/review-scope.ts";
import { notOnSide } from "../../diff/read.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** A stage whose snapshot lists `a.ts` and a `link.ts` that will point outside the root. */
function stage(root: string) {
	const file = (rel: string) => ({ rel, status: "A", add: 1, del: 0, binary: false, truncated: false, lines: [] });
	return reviewRoute({ place: { root, repo: "repo" }, files: [file("a.ts"), file("link.ts")] });
}

describe("the pane's whole-file mode", () => {
	const root = temps.track(mkdtempSync(join(tmpdir(), "pi-review-whole-")));

	test("draws the file in the page's own pane, with the head naming the side and offering the other", async () => {
		const { handler } = stage(root);
		const response = await reply(handler, request("GET", "/new?scope=branch&file=a.ts&whole=1"));
		expect(response.status).toBe(200);
		const html = String(response.body);
		const body = html.slice(html.indexOf("<body"));
		// One page, one selection, one mode: the rail the page always draws, and this file's one section.
		expect(body).toContain('<div class="rv-side-scroll">');
		expect(body.match(/class="rv-file"/g)).toHaveLength(1);
		// The body is the kit's counted panel — what the browse page reads a file in — and not the diff.
		expect(body).toContain('<pre class="bf-code bf-code--numbered bf-code--wrap" data-path="a.ts"');
		expect(body).not.toContain("browse-diff-sign");
		// The head names the mode and the side the comparison ends on, and offers the other beside it.
		expect(body).toContain("whole · HEAD");
		expect(body).toContain("side=main");
	});

	test("draws the side the address asks for, and refuses one the comparison does not name", async () => {
		const { handler } = stage(root);
		const other = await reply(handler, request("GET", "/new?scope=branch&file=a.ts&whole=1&side=main"));
		expect(other.status).toBe(200);
		expect(String(other.body)).toContain("whole · main");
		// A word neither end carries is refused with the ends it does have, rather than answered with a
		// version the diff was not talking about.
		const none = await reply(handler, request("GET", "/new?scope=branch&file=a.ts&whole=1&side=nosuch"));
		expect(none.status).toBe(400);
		// The sentence is the page's, so its quotes are escaped: what matters is the word refused and the
		// ends that do exist.
		expect(String(none.body)).toContain("this comparison has no");
		expect(String(none.body)).toContain("main with HEAD");
	});

	test("draws a side with no text as its sentence, and still draws the page", async () => {
		const { handler } = reviewRoute({
			place: { root, repo: "repo" },
			files: [stubFile("a.ts", 1)],
			text: async (_rel, side) => ({ kind: "failed", message: notOnSide(side) }),
		});
		const response = await reply(handler, request("GET", "/new?scope=branch&file=a.ts&whole=1&side=main"));
		expect(response.status).toBe(200);
		// A deleted file is a side and not an error: the sentence sits where the body would be, and the
		// reader can still comment on the other side of the same file.
		expect(String(response.body)).toContain("that file is not in main");
	});

	test("draws a tree path that resolves outside the checkout as a sentence, not a body", async () => {
		const outside = temps.track(mkdtempSync(join(tmpdir(), "pi-review-outside-")));
		writeFileSync(join(outside, "secret.ts"), "secret\n");
		symlinkSync(join(outside, "secret.ts"), join(root, "link.ts"));
		// `change` ends on the tree, and the tree is the one side read off the disk: the address still answers
		// the page, and the body says why it holds nothing.
		const change = comparisonOf("change");
		const { handler } = reviewRoute({
			place: { root, repo: "repo" },
			scope: change,
			snapshotScope: change,
			files: [stubFile("link.ts", 1)],
		});
		const response = await reply(handler, request("GET", "/new?scope=change&file=link.ts&whole=1"));
		expect(response.status).toBe(200);
		expect(String(response.body)).toContain("That path resolves outside the checkout this review reads.");
		expect(String(response.body)).not.toContain('<pre class="bf-code');
	});

	test("answers a file the comparison does not list with the diff it was on", async () => {
		const { handler } = stage(root);
		const response = await reply(handler, request("GET", "/new?scope=branch&file=other.ts&whole=1"));
		expect(response.status).toBe(200);
		// The mode is a property of a selection, so an address naming a file this comparison does not
		// draw is the page it was, not an error and not a mode over nothing.
		expect(String(response.body)).not.toContain("whole · ");
		expect(String(response.body)).toContain("rv-diff");
	});

	test("no longer answers the document it replaced, or that document's script", async () => {
		const { handler } = stage(root);
		// Neither address is a route any more, so both fall to the page's id branch and are refused there
		// exactly as `/code/review/no-such-id` is — the document has no door, and no alias to one.
		expect((await reply(handler, request("GET", "/file?path=a.ts"))).status).toBe(403);
		expect((await reply(handler, request("GET", "/file.js"))).status).toBe(403);
	});
});
