/**
 * The test tree's layout.
 *
 * A suite lives beside the extension or `lib/` subsystem it covers, `test/` holds only the
 * shared helpers, the suite manifest, and the package-level contracts, and every test file is
 * declared in `test/suite-manifest.ts` — a root contract under `ROOT_SUITES`, a capability suite
 * under its owner's list. A file outside that shape is a file the next session will not find,
 * which is why this is a gate and not a feature test.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { posixPath } from "./helpers/files.ts";
import { dirsOf, extensionsDir, filesIn, libDir, repo, testDir } from "./helpers/scan.ts";
import { EXTENSION_SUITES, declaredRootSuites, declaredSuiteFiles } from "./suite-manifest.ts";

/** Every test file the layout governs, relative to the repository root. */
function layoutTestFiles(): string[] {
	return [extensionsDir, libDir, posixPath(join(repo, "scripts"))]
		.flatMap((root) => filesIn(root))
		.filter((file) => file.endsWith(".test.ts"))
		.map((file) => file.slice(repo.length + 1))
		.sort();
}

/**
 * The directories `test/` may hold.
 *
 * `helpers/` is the shared doubles every case may import; a tier holds library code *and the cases about
 * that library*, which is why it is a directory rather than another helper: the kernel's own suite will
 * sit beside the doubles it checks. A tier joins this list with the first file that lives in it — nothing
 * is admitted in advance, because a directory that holds nothing is a promise rather than a place.
 *
 * `ledger/` and `gates/` are the two entries here that are not tiers: they hold data a gate reads —
 * one module per named suite height, and one module per law, which `laws.test.ts` runs and `bun test`
 * collects only through it — and admitting them to this one list is what keeps the list closed
 * rather than growing a second allowlist (#1247, #1256).
 */
const TIERS: readonly string[] = ["helpers", "kernel", "property", "acceptance", "ledger", "gates"];

describe("test layout", () => {
	test("test/ holds only the tiers and package-level tests", () => {
		const dirs = dirsOf(testDir);
		expect(
			dirs.filter((name) => !TIERS.includes(name)),
			"add the tier to TIERS with the first file that lives in it",
		).toEqual([]);
		// The shared helpers are the one directory that always exists: every tier imports them, and a
		// tree without them would pass this check while failing everything else.
		expect(dirs).toContain("helpers");
		// The manifest's fourth list is the whole set: a contract here that is not declared, or a
		// declared one that is gone, is the same failure in either direction. The walk is recursive
		// because a tier may hold a suite of its own — `kernel/` does not yet, `property/` does — and a
		// flat read of `test/` would let one sit there undeclared.
		const rootTests = filesIn(testDir)
			.filter((file) => file.endsWith(".test.ts"))
			.map((file) => file.slice(repo.length + 1))
			.sort();
		expect(rootTests).toEqual(declaredRootSuites());
	});

	test("every extension has a declared suite", () => {
		const missing = dirsOf(extensionsDir).filter((name) => (EXTENSION_SUITES[name] ?? []).length === 0);
		expect(missing, "declare a capability suite in test/suite-manifest.ts").toEqual([]);
	});

	test("helper files live only under test/helpers", () => {
		const helperFiles = [extensionsDir, libDir, testDir]
			.flatMap((root) => filesIn(root))
			.filter((file) => file.endsWith("/helpers.ts") && !file.startsWith(`${testDir}/helpers`));
		expect(helperFiles).toEqual([]);
	});

	test("every test file is a declared suite", () => {
		const declared = new Set(declaredSuiteFiles());
		const offenders = layoutTestFiles().filter((file) => !declared.has(file));
		expect(offenders, "declare the suite in test/suite-manifest.ts").toEqual([]);
	});

	test("every declared suite exists", () => {
		const missing = declaredSuiteFiles().filter((file) => !existsSync(join(repo, file)));
		expect(missing, "create the declared suite, or remove it from the manifest").toEqual([]);
	});
});
