/**
 * A picture's pixel size, read from its header rather than by decoding it.
 *
 * Two suites hold a shipped image to a size: `site-docs` to the source a derivative came from, and
 * `docs-assets` to the width and height `docs/index.md` puts on the hero. PNG and the three WebP
 * chunk shapes are all this repository's pages serve; a format that appears later answers
 * `undefined` so a case fails instead of passing silently.
 */

import { readFileSync } from "node:fs";

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The picture's size in pixels, or `undefined` for a format this reader does not know. */
export function imageSize(file: string): { width: number; height: number } | undefined {
	const bytes = readFileSync(file);
	if (bytes.subarray(0, 8).equals(PNG_MAGIC)) {
		return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
	}
	if (bytes.subarray(0, 4).toString("ascii") !== "RIFF") return undefined;
	const chunk = bytes.subarray(12, 16).toString("ascii");
	if (chunk === "VP8X") {
		return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
	}
	if (chunk === "VP8L") {
		const bits = bytes.readUInt32LE(21);
		return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
	}
	return undefined;
}
