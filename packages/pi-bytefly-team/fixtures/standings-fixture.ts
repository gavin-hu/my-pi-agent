/**
 * One temp board for the two suites about the store that used to hold a name.
 *
 * `team-retired.test.ts` and `standings-legacy.test.ts` each need a board directory and the lock beside
 * it, and the shared-helper guard refuses a body two suites carry — so the fixture lives here.
 */

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { TeamFile } from "@gavin-hu/pi-bytefly-team/extensions/team/roster/team-retired.ts";
import { tempDir } from "../../../test/helpers/env.ts";

/** The suite's clock: one moment, so a record's `at` is a literal a case can print. */
export const FIXTURE_NOW = 1_000_000;

/** One directory per suite, removed when the process ends. */
export { tempDir as boardRoot };

/** One board directory of this case's own, with the lock beside it as the product files it. */

export function boardDir(root: string, name: string): TeamFile {
	const dir = join(root, name);
	mkdirSync(dir, { recursive: true });
	return { dir, lockDir: join(root, `${name}-presence`), now: FIXTURE_NOW };
}

/** Remove a suite's directory when it is done. */
export function dropRoot(root: string): void {
	rmSync(root, { recursive: true, force: true });
}
