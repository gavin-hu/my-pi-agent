/**
 * The one loader of the schema's stray-field refusal.
 *
 * Both tools refuse a field their verb does not read, and the reader that answers is
 * `lib/host/stray-fields.ts`. Two `import()`s of it inside one entry can read a half-initialised
 * namespace (#1193), so the deferral lives here and each tool's dispatch calls this: the argument
 * shapes are the caller's, and this body only forwards them.
 *
 * An entry-level module rather than an area's: the cards and the mail both need it, and neither
 * area may reach the other's files. The entry's own files are the wiring, which is what this is.
 */

import type { ActionFields, SiblingFields } from "@gavin-hu/pi-bytefly/lib/host/stray-fields.ts";

/** Why a call carries a field its action does not act on, or nothing when it is clean. */
export async function strayFieldOf(
	action: string,
	args: Record<string, unknown>,
	fields: ActionFields,
	siblings: readonly SiblingFields[] = [],
): Promise<string | undefined> {
	const { strayField } = await import("@gavin-hu/pi-bytefly/lib/host/stray-fields.ts");
	return strayField(action, args, fields, siblings);
}
