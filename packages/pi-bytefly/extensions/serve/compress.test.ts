/**
 * The server's compression gate: a stylesheet is a text asset like a page or a script, so it is
 * gzipped when the client asks and carries `Vary` either way.
 */

import { describe, expect, test } from "bun:test";
import { cssResponse } from "@gavin-hu/pi-bytefly/lib/surface/http/response.ts";
import { settle } from "./compress.ts";

describe("compression of a stylesheet asset", () => {
	test("gzip is negotiated with a Vary header on the identity answer", () => {
		const css = "body{margin:0}".repeat(200);
		const identity = settle(cssResponse(css), undefined, "GET");
		expect(identity.headers.Vary).toBe("Accept-Encoding");
		expect(identity.headers["Content-Encoding"]).toBeUndefined();
		const compressed = settle(cssResponse(css), "gzip", "GET");
		expect(compressed.headers["Content-Encoding"]).toBe("gzip");
		expect(Buffer.isBuffer(compressed.body)).toBe(true);
	});

	test("a HEAD names the encoding without building the compressed bytes", () => {
		const css = "body{margin:0}".repeat(200);
		const head = settle(cssResponse(css), "gzip", "HEAD");
		expect(head.headers["Content-Encoding"]).toBe("gzip");
		expect(typeof head.body).toBe("string");
	});
});
