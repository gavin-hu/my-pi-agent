/**
 * The whole-file route: a path the review lists, read under the root it reviews.
 *
 * The route decides three things a view cannot — whether the file is in this review at all,
 * whether its bytes stay inside the checkout, and what a binary or a cut file answers — so
 * the cases here drive the handler, over a stub reader whose text is a fixture.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { request, reply, reviewRoute } from "../../../../test/helpers/review-route.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** A stage whose snapshot lists `a.ts` and a `link.ts` that will point outside the root. */
function stage(root: string) {
	const file = (rel: string) => ({ rel, status: "A", add: 1, del: 0, binary: false, truncated: false, lines: [] });
	return reviewRoute({ place: { root, repo: "repo" }, files: [file("a.ts"), file("link.ts")] });
}

describe("the whole-file route", () => {
	const root = temps.track(mkdtempSync(join(tmpdir(), "pi-review-file-")));

	test("serves a listed file's whole text, in the kit's counted panel", async () => {
		const { handler } = stage(root);
		const response = await reply(handler, request("GET", "/file?scope=base&path=a.ts"));
		expect(response.status).toBe(200);
		const html = String(response.body);
		// Read from the body, not the sheet: `REVIEW_CSS` is inlined in a `<style>` above it and rules
		// the diff's gutters, so a bare `toContain` would pass on a page that drew no body at all.
		const body = html.slice(html.indexOf("<body"));
		expect(body).toContain('<pre class="bf-code bf-code--numbered bf-code--wrap" data-path="a.ts"');
		expect(body).toContain('class="bf-code__line"');
		// A whole file is not a comparison: no sign, and no second number column.
		expect(body).not.toContain("browse-diff-no");
		expect(body).not.toContain("browse-diff-sign");
	});

	test("refuses a path the review does not list, and a request that names none", async () => {
		const { handler } = stage(root);
		expect((await reply(handler, request("GET", "/file?path=other.ts"))).status).toBe(404);
		expect((await reply(handler, request("GET", "/file"))).status).toBe(404);
	});

	test("refuses a listed path that resolves outside the root", async () => {
		const outside = temps.track(mkdtempSync(join(tmpdir(), "pi-review-outside-")));
		writeFileSync(join(outside, "secret.ts"), "secret\n");
		symlinkSync(join(outside, "secret.ts"), join(root, "link.ts"));
		const { handler } = stage(root);
		expect((await reply(handler, request("GET", "/file?path=link.ts"))).status).toBe(403);
	});

	test("draws the page's comparison whatever the address asked with", async () => {
		const { handler } = stage(root);
		const response = await reply(handler, request("GET", "/file?scope=staged&path=a.ts"));
		expect(response.status).toBe(200);
		// The way back names the comparison the page is on, not the one a stale link carried — and the
		// section a link with no provenance falls back to.
		expect(String(response.body)).toContain('href="/codebase/review/new?scope=branch#rv-file-0"');
	});

	test("lands where the address says, and returns to the page it came from", async () => {
		const { handler } = stage(root);
		const at = async (query: string) => String((await reply(handler, request("GET", `/file?path=a.ts${query}`))).body);

		// `a.ts` is listed with no lines, so a line is only real up to what the file drew: the reader's
		// row is kept when the route drew it, and dropped — not clamped to the last row — when it did not.
		expect(await at("&line=1")).toContain("#rv-file-0:1");
		expect(await at("&line=99")).toContain('href="/codebase/review/new?scope=branch#rv-file-0"');
		expect(await at("&line=abc")).toContain('href="/codebase/review/new?scope=branch#rv-file-0"');
		expect(await at("&line=0")).toContain('href="/codebase/review/new?scope=branch#rv-file-0"');

		// A section index the review still draws is kept; a stale one falls back to the first section,
		// which is where the view returned before it carried a way back at all.
		expect(await at("&back=1")).toContain('href="/codebase/review/new?scope=branch#rv-file-1"');
		expect(await at("&back=99")).toContain('href="/codebase/review/new?scope=branch#rv-file-0"');
		expect(await at("&back=abc")).toContain('href="/codebase/review/new?scope=branch#rv-file-0"');

		// The focused page is one section, so its way back names it rather than a section of the full one.
		expect(await at("&back=focus&line=1")).toContain(
			'href="/codebase/review/new?scope=branch&amp;file=a.ts#rv-file-0:1"',
		);
	});

	test("serves the file view's own script, and loads it from the page", async () => {
		const { handler } = stage(root);
		const script = await reply(handler, request("GET", "/file.js"));
		expect(script.status).toBe(200);
		expect(String(script.body)).toContain("rv-wrap");

		const page = await reply(handler, request("GET", "/file?path=a.ts"));
		expect(String(page.body)).toContain('src="/codebase/review/file.js"');
		// The page serves no key sheet, so it draws no trigger for one.
		expect(String(page.body)).not.toContain('id="keys-open"');
	});

	test("names the repository it read and the comparison the page is on", async () => {
		const { handler } = stage(root);
		const response = await reply(handler, request("GET", "/file?path=a.ts"));
		// The header's facts carry the repo, the footer the comparison — the diff page's split, with the
		// frame's one footer id on it now.
		expect(String(response.body)).toContain('<div class="bf-app__facts">repo</div>');
		expect(String(response.body)).toContain('<span class="bf-footer__facts" id="cb-facts">main...HEAD</span>');
	});

	test("answers a session with no page open before it reads anything", async () => {
		const { handler } = reviewRoute({ scope: undefined });
		expect((await reply(handler, request("GET", "/file?path=a.ts"))).status).toBe(409);
	});
});
