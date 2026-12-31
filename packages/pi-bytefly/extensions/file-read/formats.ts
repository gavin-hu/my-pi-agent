/**
 * The supported formats, in one table.
 *
 * The tool handler, the config defaults, the `formats` merge, and the
 * unsupported-file error all derive from `FORMATS`, so a format is a local
 * change: one extractor module plus one entry here.
 */

import { extname } from "node:path";
import type { FormatExtractor } from "./extract/file.ts";
import { extractDocxText } from "./extract/docx.ts";
import { extractPdfDocument } from "./extract/pdf.ts";
import { extractXlsxText } from "./extract/xlsx.ts";

interface FormatRow {
	/** Stable id, also the `file-read.formats` key in `bytefly.json` and the output `format`. */
	id: string;
	/** Lower-case extensions, with the dot, that select this format. */
	extensions: readonly string[];
	/** Enabled unless `file-read.formats[id]` in `bytefly.json` says otherwise. */
	defaultEnabled: boolean;
	/** Extractor; runs the format's parser and throws a readable error when it fails. */
	extract: FormatExtractor;
}

export const FORMATS = [
	{ id: "pdf", extensions: [".pdf"], defaultEnabled: true, extract: extractPdfDocument },
	{ id: "docx", extensions: [".docx"], defaultEnabled: true, extract: extractDocxText },
	{ id: "xlsx", extensions: [".xlsx"], defaultEnabled: true, extract: extractXlsxText },
] as const satisfies readonly FormatRow[];

export type FormatId = (typeof FORMATS)[number]["id"];
export type ReadFormat = (typeof FORMATS)[number];

/** Every format id, in table order. */
export const FORMAT_IDS = FORMATS.map((format) => format.id);

/** Every supported extension, e.g. `[".pdf", ".docx"]`. */
export function supportedExtensions(): string[] {
	return FORMATS.flatMap((format) => [...format.extensions]);
}

/** The format selected by a path's extension, or undefined when unsupported. */
export function detectFormat(path: string): ReadFormat | undefined {
	const ext = extname(path).toLowerCase();
	return FORMATS.find((format) => (format.extensions as readonly string[]).includes(ext));
}

/** A targeted hint for a known-but-unsupported extension, or undefined. */
const UNSUPPORTED_HINTS: Readonly<Record<string, string>> = {
	".xls": "Legacy .xls is not supported; convert it to .xlsx first.",
};

export function unsupportedHint(path: string): string | undefined {
	const ext = extname(path).toLowerCase();
	return Object.hasOwn(UNSUPPORTED_HINTS, ext) ? UNSUPPORTED_HINTS[ext] : undefined;
}
