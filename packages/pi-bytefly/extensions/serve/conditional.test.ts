/**
 * Conditional GET for cacheable assets: weak entity-tag comparison and the 304 rewrite `respond`
 * applies before writing a response out.
 */

import { describe, expect, test } from "bun:test";
import type { ServeResponse } from "@gavin-hu/pi-bytefly/lib/surface/http/response.ts";
import { matchesIfNoneMatch, revalidate } from "./conditional.ts";

function asset(overrides: Partial<ServeResponse> = {}): ServeResponse {
	return {
		status: 200,
		headers: {
			"Content-Type": "text/javascript; charset=utf-8",
			"Cache-Control": "no-cache",
			ETag: 'W/"abc123"',
			Vary: "Accept-Encoding",
			"Content-Encoding": "gzip",
		},
		body: Buffer.from("compressed"),
		...overrides,
	};
}

describe("matchesIfNoneMatch", () => {
	test("compares weakly, accepts a list, and honours the wildcard", () => {
		expect(matchesIfNoneMatch('W/"abc123"', 'W/"abc123"')).toBe(true);
		expect(matchesIfNoneMatch('"abc123"', 'W/"abc123"')).toBe(true);
		expect(matchesIfNoneMatch('W/"other", W/"abc123"', 'W/"abc123"')).toBe(true);
		expect(matchesIfNoneMatch("*", 'W/"abc123"')).toBe(true);
		expect(matchesIfNoneMatch('W/"other"', 'W/"abc123"')).toBe(false);
		expect(matchesIfNoneMatch(undefined, 'W/"abc123"')).toBe(false);
	});
});

describe("revalidate", () => {
	test("rewrites a matching GET or HEAD response to 304 without the body or encoding", () => {
		for (const method of ["GET", "HEAD"]) {
			const out = revalidate(asset(), 'W/"abc123"', method);
			expect(out.status, method).toBe(304);
			expect(out.body, method).toBeUndefined();
			expect(out.headers["ETag"], method).toBe('W/"abc123"');
			expect(out.headers["Cache-Control"], method).toBe("no-cache");
			expect(out.headers.Vary, method).toBe("Accept-Encoding");
			expect(out.headers["Content-Encoding"], method).toBeUndefined();
		}
	});

	test("leaves a non-matching, non-asset, or non-200 response untouched", () => {
		const plain = asset();
		expect(revalidate(plain, 'W/"other"', "GET")).toBe(plain);
		expect(revalidate(plain, undefined, "GET")).toBe(plain);
		expect(revalidate(plain, 'W/"abc123"', "POST")).toBe(plain);
		const unvalidated = asset({ headers: { "Content-Type": "text/html", "Cache-Control": "no-store" } });
		expect(revalidate(unvalidated, "*", "GET")).toBe(unvalidated);
		const refused = asset({ status: 403 });
		expect(revalidate(refused, 'W/"abc123"', "GET")).toBe(refused);
	});
});
