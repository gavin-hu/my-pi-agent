/**
 * The served `/theme.js` wrapper: the session's palette slots replace only a successful theme
 * script reply, after the router has accepted the request and set its headers.
 */

import { describe, expect, test } from "bun:test";
import type { LoopbackHandler, LoopbackReply, LoopbackRequest } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import { themeScript, webThemeSlots } from "@gavin-hu/pi-bytefly/lib/surface/page/theme.ts";
import { THEME_JS_PATH } from "@gavin-hu/pi-bytefly/lib/surface/page/paths.ts";
import { withThemeScript } from "./theme.ts";

function request(url: string): LoopbackRequest {
	return { method: "GET", url, headers: { host: "127.0.0.1" }, body: "" };
}

function script(): LoopbackReply {
	return {
		result: {
			status: 200,
			headers: { "Content-Type": "text/javascript; charset=utf-8", "X-Test": "1" },
			body: "static",
		},
	};
}

describe("the served theme script", () => {
	test("replaces a successful /theme.js body with the session's scripts and keeps its headers", async () => {
		const reply = script();
		let after = 0;
		reply.afterResponse = () => {
			after++;
		};
		const wrapped = withThemeScript(
			() => reply,
			() => "bytefly-warm",
		);
		const out = await wrapped(request(THEME_JS_PATH));
		expect(out.result.status).toBe(200);
		expect(out.result.headers["X-Test"]).toBe("1");
		expect(out.result.headers["Cache-Control"]).toBe("no-cache");
		expect(out.result.headers["ETag"]).toMatch(/^W\/"/);
		expect(out.result.body).toBe(themeScript(webThemeSlots("bytefly-warm")));
		expect(out.afterResponse).toBe(reply.afterResponse);
		out.afterResponse?.();
		expect(after).toBe(1);
	});

	test("passes every other path through without reading the theme", async () => {
		let reads = 0;
		const reply = script();
		const wrapped = withThemeScript(
			() => reply,
			() => {
				reads++;
				return "bytefly-warm";
			},
		);
		const out = await wrapped(request("/"));
		expect(out).toBe(reply);
		expect(reads).toBe(0);
	});

	test("passes a refused or non-conforming /theme.js reply through unchanged", async () => {
		let reads = 0;
		const theme = () => {
			reads++;
			return "bytefly-warm";
		};
		const refused: LoopbackReply = { result: { status: 403, headers: {}, body: "refused" } };
		const refusedOut = await withThemeScript(() => refused, theme)(request(THEME_JS_PATH));
		expect(refusedOut).toBe(refused);
		const missing: LoopbackReply = { result: { status: 404, headers: {}, body: "missing" } };
		const missingOut = await withThemeScript(() => missing, theme)(request(THEME_JS_PATH));
		expect(missingOut).toBe(missing);
		expect(reads).toBe(0);
	});

	test("reads the live theme on every /theme.js request and matches a query path", async () => {
		let setting = "bytefly-warm";
		const wrapped = withThemeScript(
			() => script(),
			() => setting,
		);
		const warm = await wrapped(request(`${THEME_JS_PATH}?v=1`));
		expect(warm.result.body).toBe(themeScript(webThemeSlots("bytefly-warm")));
		setting = "bytefly-cool/bytefly-warm";
		const pair = await wrapped(request(`${THEME_JS_PATH}?v=2`));
		expect(pair.result.body).toBe(themeScript(webThemeSlots("bytefly-cool/bytefly-warm")));
		expect(pair.result.body).not.toBe(warm.result.body);
		expect(pair.result.headers["ETag"]).not.toBe(warm.result.headers["ETag"]);
	});

	test("serves both canvases for each dual single theme", async () => {
		let setting = "bytefly-cool";
		const wrapped = withThemeScript(
			() => script(),
			() => setting,
		);
		const cool = await wrapped(request(THEME_JS_PATH));
		expect(cool.result.body).toContain('var L="cool-light",D="cool",P=null');
		setting = "bytefly-warm";
		const warm = await wrapped(request(`${THEME_JS_PATH}?v=2`));
		expect(warm.result.body).toContain('var L="warm-light",D="warm",P=null');
	});

	test("passes an already-custom handler result through for a non-string body", async () => {
		const handler: LoopbackHandler = () => ({ result: { status: 200, headers: {}, body: Buffer.from("bytes") } });
		const wrapped = withThemeScript(handler, () => "bytefly-warm");
		const out = await wrapped(request(THEME_JS_PATH));
		expect(Buffer.isBuffer(out.result.body)).toBe(true);
	});
});
