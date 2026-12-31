/**
 * The format table: one source for ids, extensions, detection, and unsupported hints.
 */

import { describe, expect, test } from "bun:test";
import { FORMATS, FORMAT_IDS, detectFormat, supportedExtensions, unsupportedHint } from "./formats.ts";

describe("format table", () => {
	test("ids derive from the table and every row carries its contract", () => {
		expect(FORMAT_IDS).toEqual(FORMATS.map((format) => format.id));
		expect(FORMAT_IDS).toEqual(["pdf", "docx", "xlsx"]);
		for (const format of FORMATS) {
			expect(format.extensions.length).toBeGreaterThan(0);
			expect(typeof format.extract).toBe("function");
			for (const extension of format.extensions) expect(extension === extension.toLowerCase()).toBe(true);
		}
	});

	test("detects a format by extension case-insensitively", () => {
		expect(detectFormat("report.pdf")?.id).toBe("pdf");
		expect(detectFormat("REPORT.DOCX")?.id).toBe("docx");
		expect(detectFormat("workbook.xlsx")?.id).toBe("xlsx");
		expect(detectFormat("notes.txt")).toBeUndefined();
		expect(detectFormat("pdf")).toBeUndefined();
	});

	test("lists every supported extension", () => {
		expect(supportedExtensions()).toEqual([".pdf", ".docx", ".xlsx"]);
	});

	test("hints known-but-unsupported extensions only", () => {
		expect(unsupportedHint("old.xls")).toContain("convert it to .xlsx");
		expect(unsupportedHint("OLD.XLS")).toContain("convert it to .xlsx");
		expect(unsupportedHint("report.pdf")).toBeUndefined();
		expect(unsupportedHint("notes.txt")).toBeUndefined();
	});
});
