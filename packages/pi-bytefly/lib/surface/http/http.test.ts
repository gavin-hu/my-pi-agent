/**
 * The loopback HTTP kit: the page header policy, the response builders, the
 * request-envelope helpers, and the `Host` rules.
 */

import { describe, expect, test } from "bun:test";
import { cssHeaders, eventHeaders, jsonHeaders, PAGE_CSP, pageHeaders } from "./headers.ts";
import { cssResponse, htmlResponse, jsonError, jsonResponse, scriptResponse, textResponse } from "./response.ts";
import { LOOPBACK_HOSTS } from "./router.ts";
import { hostHeaderName, isAllowedHostHeader, isLocalHostHeader, parseRequestUrl } from "./router.ts";

/** The header sets a page-carrying response uses, by name. */
const SETS = [
	["page", pageHeaders, "text/html; charset=utf-8"],
	["json", jsonHeaders, "application/json; charset=utf-8"],
	["css", cssHeaders, "text/css; charset=utf-8"],
] as const;

/** The sets that are revalidated assets rather than no-store replies. */
const ASSET_SETS: readonly string[] = ["css"];

// --- The header policy ------------------------------------------------------

describe("the page header sets", () => {
	test("share one page policy", () => {
		for (const [name, build] of SETS) {
			expect(build()["Content-Security-Policy"], name).toBe(PAGE_CSP);
		}
	});

	test("carry the framing refusal, the permissions refusal and the cache envelope", () => {
		for (const [name, build] of SETS) {
			const headers = build();
			expect(headers["X-Frame-Options"], name).toBe("DENY");
			expect(headers["X-Content-Type-Options"], name).toBe("nosniff");
			expect(headers["Referrer-Policy"], name).toBe("no-referrer");
			expect(headers["Permissions-Policy"], name).toContain("camera=()");
			expect(headers["Permissions-Policy"], name).toContain("geolocation=()");
			expect(headers["Permissions-Policy"], name).not.toContain("clipboard");
			expect(headers["Cache-Control"], name).toBe(ASSET_SETS.includes(name) ? "no-cache" : "no-store");
		}
	});

	test("refuse framing, a re-pointed base, and a form submission", () => {
		// The three directives a page needs to be safe to leave open; stated once
		// here so a route cannot quietly serve a weaker policy.
		expect(PAGE_CSP).toContain("frame-ancestors 'none'");
		expect(PAGE_CSP).toContain("base-uri 'self'");
		expect(PAGE_CSP).toContain("form-action 'none'");
		expect(PAGE_CSP).toContain("default-src 'none'");
		expect(PAGE_CSP).toContain("script-src 'self'");
		expect(PAGE_CSP).toContain("style-src 'self'");
		expect(PAGE_CSP).not.toContain("unsafe-inline");
	});

	test("name their own content type", () => {
		for (const [name, build, contentType] of SETS) {
			expect(build()["Content-Type"], name).toBe(contentType);
		}
	});

	test("return a fresh object, so a route can add a header safely", () => {
		const first = pageHeaders();
		first.Allow = "GET, HEAD";
		expect(pageHeaders().Allow).toBeUndefined();
		expect(jsonHeaders().Allow).toBeUndefined();
	});
});

describe("eventHeaders", () => {
	test("is an event stream, not a document", () => {
		const headers = eventHeaders();
		expect(headers["Content-Type"]).toBe("text/event-stream; charset=utf-8");
		expect(headers["Cache-Control"]).toBe("no-store");
		expect(headers.Connection).toBe("keep-alive");
		expect(headers["X-Accel-Buffering"]).toBe("no");
	});

	test("claims no page policy, because the page that opens it carries one", () => {
		expect(eventHeaders()["Content-Security-Policy"]).toBeUndefined();
	});

	test("is fresh per call", () => {
		const first = eventHeaders();
		first.Connection = "close";
		expect(eventHeaders().Connection).toBe("keep-alive");
	});
});

// --- The response builders --------------------------------------------------

describe("response builders", () => {
	test("an HTML response carries the page policy", () => {
		const response = htmlResponse(200, "<p>hi</p>");
		expect(response.status).toBe(200);
		expect(response.body).toBe("<p>hi</p>");
		expect(response.headers["Content-Type"]).toContain("text/html");
		expect(response.headers["Content-Security-Policy"]).toBe(PAGE_CSP);
	});

	test("an HTML response merges the headers a route adds", () => {
		// The 405 page states its `Allow` this way; the merge must not drop the policy.
		const response = htmlResponse(405, "no", { Allow: "GET, HEAD" });
		expect(response.headers.Allow).toBe("GET, HEAD");
		expect(response.headers["Content-Security-Policy"]).toBe(PAGE_CSP);
	});

	test("a JSON response serializes once, with the JSON type", () => {
		const response = jsonResponse(200, { ok: true, items: [1, 2] });
		expect(response.body).toBe('{"ok":true,"items":[1,2]}');
		expect(response.headers["Content-Type"]).toContain("application/json");
	});

	test("the error envelope is `{ error }`", () => {
		const response = jsonError(404, "That page does not exist.");
		expect(response.status).toBe(404);
		expect(JSON.parse(String(response.body))).toEqual({ error: "That page does not exist." });
	});

	test("a text response keeps the envelope and changes only the type", () => {
		const response = textResponse(500, "Internal error");
		expect(response.body).toBe("Internal error");
		expect(response.headers["Content-Type"]).toContain("text/plain");
		expect(response.headers["X-Content-Type-Options"]).toBe("nosniff");
	});

	test("an asset response carries a stable weak ETag and revalidates", () => {
		const first = scriptResponse("console.log(1)");
		const same = scriptResponse("console.log(1)");
		const moved = scriptResponse("console.log(2)");
		expect(first.headers["ETag"]).toMatch(/^W\/"[0-9a-f]{16}"$/);
		expect(same.headers["ETag"]).toBe(first.headers["ETag"]);
		expect(moved.headers["ETag"]).not.toBe(first.headers["ETag"]);
		expect(first.headers["Content-Type"]).toBe("text/javascript; charset=utf-8");
		expect(first.headers["Cache-Control"]).toBe("no-cache");
		expect(first.headers["Content-Security-Policy"]).toBe(PAGE_CSP);
		expect(first.headers["Permissions-Policy"]).toContain("camera=()");
	});

	test("a CSS response is a stylesheet asset, not markup", () => {
		const response = cssResponse("body{}");
		expect(response.status).toBe(200);
		expect(response.body).toBe("body{}");
		expect(response.headers["Content-Type"]).toBe("text/css; charset=utf-8");
		expect(response.headers["Cache-Control"]).toBe("no-cache");
		expect(response.headers["ETag"]).toMatch(/^W\/"/);
	});
});

// --- The request envelope ---------------------------------------------------

describe("parseRequestUrl", () => {
	test("splits a path target into its path and query", () => {
		const parsed = parseRequestUrl("/browse/sub?mode=staged&q=a%20b");
		expect(parsed?.pathname).toBe("/browse/sub");
		expect(parsed?.search.get("mode")).toBe("staged");
		expect(parsed?.search.get("q")).toBe("a b");
	});

	test("parses the root with an empty query", () => {
		const parsed = parseRequestUrl("/");
		expect(parsed?.pathname).toBe("/");
		expect([...(parsed?.search.keys() ?? [])]).toEqual([]);
	});

	test("accepts an absolute target, keeping only its own path", () => {
		// A proxy-style absolute target must not become an open redirect: the origin
		// in the target is ignored, so the route sees `/view/a.txt`.
		const parsed = parseRequestUrl("http://evil.example/view/a.txt?raw=1");
		expect(parsed?.pathname).toBe("/view/a.txt");
		expect(parsed?.search.get("raw")).toBe("1");
	});

	test("reports a malformed target instead of guessing", () => {
		expect(parseRequestUrl("http://[")).toBeUndefined();
	});
});

describe("isLocalHostHeader", () => {
	test("accepts every loopback spelling", () => {
		for (const host of ["127.0.0.1", "127.0.0.1:49152", "localhost", "localhost:8080", "[::1]", "[::1]:80"]) {
			expect(isLocalHostHeader({ host }, { required: true }), host).toBe(true);
		}
	});

	test("refuses a foreign host either way", () => {
		expect(isLocalHostHeader({ host: "evil.example" }, { required: true })).toBe(false);
		expect(isLocalHostHeader({ host: "evil.example" }, { required: false })).toBe(false);
	});

	test("a missing host is lenient only when not required", () => {
		expect(isLocalHostHeader({}, { required: false })).toBe(true);
		expect(isLocalHostHeader({}, { required: true })).toBe(false);
	});

	test("an empty or non-string host never satisfies a required check", () => {
		expect(isLocalHostHeader({ host: "" }, { required: false })).toBe(true);
		expect(isLocalHostHeader({ host: "" }, { required: true })).toBe(false);
		expect(isLocalHostHeader({ host: ["127.0.0.1"] }, { required: true })).toBe(false);
	});
});

describe("isAllowedHostHeader", () => {
	const hosts = [...LOOPBACK_HOSTS, "192.168.1.24"];

	test("accepts a name the server was bound on", () => {
		for (const host of ["127.0.0.1:8080", "localhost", "192.168.1.24:8080"]) {
			expect(isAllowedHostHeader({ host }, { hosts, required: true }), host).toBe(true);
		}
	});

	test("refuses a name it was not bound on", () => {
		expect(isAllowedHostHeader({ host: "192.168.1.25:8080" }, { hosts, required: true })).toBe(false);
		expect(isAllowedHostHeader({ host: "evil.example" }, { hosts, required: true })).toBe(false);
	});

	test("still fails closed on a missing host", () => {
		expect(isAllowedHostHeader({}, { hosts, required: true })).toBe(false);
		expect(isAllowedHostHeader({}, { hosts, required: false })).toBe(true);
	});
});

describe("hostHeaderName", () => {
	test("drops a port, lowercases, and keeps an IPv6 bracket", () => {
		expect(hostHeaderName("LocalHost:8080")).toBe("localhost");
		expect(hostHeaderName("[::1]:80")).toBe("[::1]");
		expect(hostHeaderName("192.168.1.24")).toBe("192.168.1.24");
		// A bare IPv6 address is not a port-bearing host, so nothing is stripped.
		expect(hostHeaderName("::1")).toBe("::1");
	});
});
