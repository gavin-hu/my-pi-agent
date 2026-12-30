/**
 * The PDF extractor seam: only a missing unpdf package earns install guidance; a broken import is
 * its own failure.
 */

import { describe, expect, test } from "bun:test";
import { extractPdfText } from "./pdf.ts";

describe("extractPdfText", () => {
	test("reports a missing unpdf package with the install guidance", async () => {
		const missing = Object.assign(new Error("Cannot find package 'unpdf'"), { code: "ERR_MODULE_NOT_FOUND" });
		await expect(
			extractPdfText(new Uint8Array(), undefined, async () => {
				throw missing;
			}),
		).rejects.toThrow(/npm i unpdf/);
	});

	test("rethrows a broken import rather than claiming the package is absent", async () => {
		await expect(
			extractPdfText(new Uint8Array(), undefined, async () => {
				throw new Error("unexpected syntax error in unpdf");
			}),
		).rejects.toThrow("unexpected syntax error in unpdf");
	});
});
