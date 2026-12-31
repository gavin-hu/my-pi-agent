/**
 * Parameter schema, output schema, and result types for the `read_doc` tool.
 */

import { Type, type Static } from "typebox";
import { READ_DOC_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { FORMAT_IDS, type FormatId } from "./formats.ts";

/** The tool's registered name, shared by the definition and its renderer. */
export const TOOL_NAME = READ_DOC_TOOL;

export const MIN_CHARS = 200;
export const MAX_CHARS = 100_000;
export const MAX_PATH_LENGTH = 4096;

export const ReadParams = Type.Object({
	path: Type.String({
		minLength: 1,
		maxLength: MAX_PATH_LENGTH,
		description: "Path to a supported file, relative to the working directory or any absolute path.",
	}),
	startIndex: Type.Optional(
		Type.Integer({
			minimum: 0,
			description: "Code-point offset to start from. Use this to read a truncated file in chunks.",
		}),
	),
	maxChars: Type.Optional(
		Type.Integer({
			minimum: MIN_CHARS,
			maximum: MAX_CHARS,
			description: "Maximum characters to return (default and ceiling: the configured maxChars).",
		}),
	),
});

export type ReadArgs = Static<typeof ReadParams>;

export const ReadOutput = Type.Object({
	path: Type.String(),
	format: StringEnum(FORMAT_IDS),
	bytes: Type.Number(),
	chars: Type.Number(),
	startIndex: Type.Number(),
	nextIndex: Type.Number(),
	truncated: Type.Boolean(),
	text: Type.String(),
});

/** A rejected read: no text was extracted, and the sentence names the reason and the retry. */
export const ReadFailure = Type.Object({
	error: Type.String(),
});

/** The published result: the extracted page or a refused call. */
export const ReadToolOutput = Type.Union([ReadOutput, ReadFailure]);

/** The runtime result, with `format` narrowed to the registry id. */
export type ReadResult = Omit<Static<typeof ReadOutput>, "format"> & { format: FormatId };
