/**
 * XLSX text extraction via the `tabularjs` package.
 *
 * `tabularjs` reads the workbook in process; every worksheet becomes a `[Sheet]`
 * heading followed by tab-separated rows. Cells keep their raw values, and a
 * numeric cell with a number format is rendered by `xlsx-format.ts` (dates in UTC,
 * percent, decimals, thousands, scientific). Formula cells show their `=FORMULA`
 * text rather than Excel's cached result. Cell styling, merged ranges, and images
 * are dropped. The pure helpers (`cellToText`, `sheetsToText`) are tested directly.
 */

import type { Cell, Worksheet } from "tabularjs";
import { stripControlChars } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { readFormatBytes, type FormatExtractor } from "./file.ts";
import { formatXlsxValue } from "./xlsx-format.ts";

/** One sheet as the text builder consumes it. */
interface Sheet {
	sheet: string;
	data: unknown[][];
}

function isSheet(value: unknown): value is Sheet {
	if (typeof value !== "object" || value === null) return false;
	const candidate = value as { sheet?: unknown; data?: unknown };
	return typeof candidate.sheet === "string" && Array.isArray(candidate.data);
}

/**
 * One cell as plain text. Tabs and newlines collapse to spaces so a cell cannot
 * break the row/column layout, and control characters are stripped. Pure.
 */
export function cellToText(value: unknown): string {
	if (value === null || value === undefined) return "";
	return stripControlChars(String(value))
		.replace(/[\t\n\r]+/g, " ")
		.trim();
}

/**
 * Render sheets as plain text: a `[<name>]` heading per non-empty sheet, then
 * tab-separated rows. Trailing empty cells and fully empty rows are dropped, and
 * sheets are separated by a blank line. Pure; returns `""` for anything that is
 * not a sheet array.
 */
export function sheetsToText(value: unknown): string {
	if (!Array.isArray(value)) return "";
	const sections: string[] = [];
	for (const entry of value) {
		if (!isSheet(entry)) continue;
		const rows = entry.data
			.map((row) => {
				if (!Array.isArray(row)) return [] as string[];
				const cells = row.map(cellToText);
				while (cells.length > 0 && cells[cells.length - 1] === "") cells.pop();
				return cells;
			})
			.filter((row) => row.some((cell) => cell !== ""));
		if (rows.length === 0) continue;
		sections.push(`[${entry.sheet}]\n${rows.map((row) => row.join("\t")).join("\n")}`);
	}
	return sections.join("\n\n");
}

function columnIndex(letters: string): number {
	let index = 0;
	for (const ch of letters.toUpperCase()) index = index * 26 + (ch.charCodeAt(0) - 64);
	return index - 1;
}

/** Cell address → number format code, keyed as `"<row>:<col>"` for lookup. */
function cellFormats(worksheet: Worksheet): Map<string, string> {
	const formats = new Map<string, string>();
	const cells = worksheet.cells as Record<string, Cell> | undefined;
	if (!cells) return formats;
	for (const [ref, cell] of Object.entries(cells)) {
		const match = /^([A-Za-z]+)(\d+)$/.exec(ref);
		if (!match || typeof cell?.format !== "string") continue;
		formats.set(`${Number(match[2]) - 1}:${columnIndex(match[1])}`, cell.format);
	}
	return formats;
}

/** Extract text from a workbook, one `[Sheet]` section per non-empty worksheet. */
export const extractXlsxText: FormatExtractor = async (file) => {
	const bytes = await readFormatBytes(file);
	const { default: tabularjs } = await import("tabularjs");
	const workbook = await tabularjs(bytes, { extension: "xlsx" });
	file.signal?.throwIfAborted();

	const sheets: Sheet[] = [];
	for (const [index, worksheet] of workbook.worksheets.entries()) {
		const formats = cellFormats(worksheet);
		const data = worksheet.data.map((row, rowIndex) => {
			if (!Array.isArray(row)) return [];
			return row.map((value, column) => {
				const format = formats.get(`${rowIndex}:${column}`);
				if (format !== undefined && typeof value === "number") return formatXlsxValue(value, format);
				return value;
			});
		});
		sheets.push({ sheet: worksheet.worksheetName ?? `Sheet${index + 1}`, data });
	}
	return sheetsToText(sheets);
};
