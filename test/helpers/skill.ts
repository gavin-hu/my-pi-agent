/**
 * Readers for a packaged skill's files.
 *
 * Every skill's structure guard asks the same questions — how tall is this file, what does the
 * frontmatter advertise, does the process run in order — so the three readers that answer them
 * live here rather than in each suite. `test/shared-helpers.test.ts` fails a second copy of any
 * of them, which is what put them here: the second skill to need one is the point a helper
 * exists.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

/** A skill's file, from the skill's own directory and a path inside it. */
export function skillTextIn(skillDir: string, path: string): string {
	return readFileSync(join(skillDir, path), "utf-8");
}

/** The frontmatter `description`, without its quotes: the line a model pays on every request. */
export function descriptionOf(text: string): string {
	const opener = 'description: "';
	const start = text.indexOf(opener);
	if (start < 0) throw new Error("no description in the frontmatter");
	const from = start + opener.length;
	return text.slice(from, text.indexOf('"\n', from));
}

/** Where each needle sits, which is what an ordering assertion reads. */
export function positions(text: string, needles: readonly string[]): number[] {
	return needles.map((needle) => text.indexOf(needle));
}
