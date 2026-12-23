/**
 * The one Pi floor doctor checks: the skill's `compatibility` line and the install page's
 * Requirements row both state the tested toolchain's lowest version, so an installed copy checks a
 * real number instead of the `"*"` peer range, and a toolchain bump cannot move one without the
 * others.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";

const REPO = join(import.meta.dir, "../../../..");

/** One file from the checkout, as its readers see it. */
function read(path: string): string {
	return readFileSync(join(REPO, path), "utf-8");
}

/** The lowest version a range admits: `^1.11.0`, `>= 1.11.0`, `~1.11.0`, and one stated bare. */
function lowestVersion(range: string | undefined): string | undefined {
	if (range === undefined) return undefined;
	return /^\s*(?:\^|>=|~)?\s*(\d+\.\d+\.\d+)/u.exec(range)?.[1];
}

/** The version root `devDependencies` names the host toolchain at. */
function toolchain(): string | undefined {
	const root = JSON.parse(read("package.json")) as {
		readonly devDependencies?: Readonly<Record<string, string>>;
	};
	return lowestVersion(root.devDependencies?.["@earendil-works/pi-coding-agent"]);
}

describe("doctor host floor", () => {
	test("the skill and the install page state the toolchain's lowest version", () => {
		const declared = toolchain();
		const skill = /^compatibility: "Pi >= (\d+\.\d+\.\d+)/mu.exec(
			read("packages/pi-bytefly/skills/doctor/SKILL.md"),
		)?.[1];
		const install = /^\| \[Pi\]\(https:\/\/pi\.dev\) >= (\d+\.\d+\.\d+)/mu.exec(read("docs/install.md"))?.[1];
		expect(declared).toBeDefined();
		expect(skill).toBe(declared);
		expect(install).toBe(declared);
	});
});
