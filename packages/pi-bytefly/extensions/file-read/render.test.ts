/**
 * Transcript rendering for `read_doc`: call line, summary, expanded body, errors, and the
 * hyperlink rule (absolute paths only).
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { getCapabilities, setCapabilities } from "@earendil-works/pi-tui";
import { expandHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { formatReadCall, formatReadResult, renderReadPath } from "./render.ts";
import type { ReadResult } from "./schema.ts";

const plainTheme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

const DETAILS: ReadResult = {
	path: "report.pdf",
	format: "pdf",
	bytes: 2_048,
	chars: 1_200,
	startIndex: 0,
	nextIndex: 1_200,
	truncated: false,
	text: "First line\nSecond line",
};

function withHyperlinks(run: () => void): void {
	const previous = getCapabilities();
	setCapabilities({ images: null, trueColor: false, hyperlinks: true });
	try {
		run();
	} finally {
		setCapabilities(previous);
	}
}

describe("read_doc render", () => {
	test("the call line names the path and paging options", () => {
		const text = formatReadCall("read_doc", { path: "report.pdf", startIndex: 2_000, maxChars: 500 }, plainTheme, {
			cwd: "/repo",
			argsComplete: true,
		});
		expect(text).toContain("read_doc");
		expect(text).toContain("report.pdf");
		expect(text).toContain("from 2,000, max 500");
	});

	test("only absolute paths get an OSC-8 hyperlink", () => {
		withHyperlinks(() => {
			const relative = renderReadPath("docs/report.pdf", plainTheme, "/repo");
			expect(relative).not.toContain("\x1b]8;;");
			expect(relative).toContain("docs/report.pdf");

			const absolute = renderReadPath("/tmp/report.pdf", plainTheme, "/repo");
			expect(absolute).toContain("\x1b]8;;");
			expect(absolute).toContain("file:///tmp/report.pdf");
		});
	});

	test("collapsed shows the summary and expand hint; expanded shows the body rows", () => {
		const collapsed = formatReadResult(
			{ content: [{ type: "text", text: "summary" }], details: DETAILS },
			{ expanded: false, isPartial: false },
			plainTheme,
		);
		expect(collapsed).toHaveLength(1);
		expect(collapsed[0].text).toContain("PDF");
		expect(collapsed[0].text).toContain("1,200 chars");
		expect(collapsed[0].text).toContain(expandHint(plainTheme));

		const expanded = formatReadResult(
			{ content: [{ type: "text", text: "summary" }], details: DETAILS },
			{ expanded: true, isPartial: false },
			plainTheme,
		);
		const joined = expanded.map((line) => line.text).join("\n");
		expect(joined).toContain("First line");
		expect(joined).toContain("Second line");
		expect(joined).not.toContain(expandHint(plainTheme));
	});

	test("partial shows the reading row and errors use the rejection row", () => {
		const partial = formatReadResult(
			{ content: [], details: undefined },
			{ expanded: false, isPartial: true, progress: " 2s" },
			plainTheme,
		);
		expect(partial[0].text).toContain("Reading..." + " 2s");

		const error = formatReadResult(
			{ content: [{ type: "text", text: "Error: no such file" }], details: undefined, isError: true },
			{ expanded: false, isPartial: false },
			plainTheme,
		);
		expect(error.map((line) => line.text).join("\n")).toContain("Error: no such file");
	});
});
