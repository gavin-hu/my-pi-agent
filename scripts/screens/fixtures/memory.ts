/**
 * The notes the `/memory` picker lists, project scope first, and the callbacks it needs.
 */

import type { MemoryEntries } from "@gavin-hu/pi-bytefly/extensions/memory/format.ts";
import type { MemoryPickerCallbacks } from "@gavin-hu/pi-bytefly/extensions/memory/view/memory-picker.ts";

/** Notes the `/memory` picker lists, project scope first. */
export const MEMORY_ENTRIES: MemoryEntries = {
	project: [
		{ text: "Run bun run check before every commit" },
		{ text: "Worktrees live in .pi/worktrees; one per task" },
		{ text: "Stage explicit paths; never git add -A" },
	],
	global: [{ text: "Prefer rg over grep for searches" }, { text: "Ask before publishing a release" }],
};

/**
 * The picker's store double: reads the fixture and refuses every write, so a
 * capture can never add or forget a note in the real store, or clear one.
 */
export const MEMORY_CALLBACKS: MemoryPickerCallbacks = {
	entries: () => MEMORY_ENTRIES,
	trusted: () => true,
	now: () => Date.UTC(2026, 11, 4, 12, 0, 0),
	add: async () => ({ changed: false }),
	update: async () => false,
	forget: async () => false,
	clear: async () => false,
};
