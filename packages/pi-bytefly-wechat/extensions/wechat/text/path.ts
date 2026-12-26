/**
 * A value from the wire becomes one filesystem name.
 *
 * The media directory and an outbound document's display name both take a string
 * a peer or the server chose, so each goes through `sanitizePathSegment`: control
 * characters and separators stripped, no leading dot, capped length, and never
 * empty. Kept in `text/` so `format.ts` and `transport/media.ts` share one rule
 * without the pure text helpers importing transport.
 */

import { stripControlChars } from "@gavin-hu/pi-bytefly/lib/base/text.ts";

/**
 * One filesystem name from a value that came off the wire: control characters and
 * path separators stripped, no leading dot, capped length, and never empty — the
 * caller names the fallback it wants for an emptied value.
 */
export function sanitizePathSegment(value: string, fallback: string): string {
	const cleaned = stripControlChars(value)
		.replace(/[\\/]/g, "_")
		.replace(/^\.+/, "")
		.trim();
	const safe = cleaned || fallback;
	return safe.length > 120 ? safe.slice(0, 120) : safe;
}

/** An inbound file's name, as one path segment. */
export function sanitizeFileName(name: string): string {
	return sanitizePathSegment(name, "file");
}
