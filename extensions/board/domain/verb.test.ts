/**
 * The landing verb loaded per call: one digest of the files that decide a landing, and the modules
 * imported under it.
 *
 * The card's point is the second describe: a process that loaded the verb once and then found the
 * disk changed must run the new file, not refuse and ask for a restart. The seams are the list, the
 * digest and the import, so no case reads the tree or reloads a module for real.
 */

import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFileSync } from "node:fs";
import { lastSegment } from "../../../lib/core/path.ts";
import { LANDING_SOURCES, loadLandingVerb, verbFingerprint } from "./verb.ts";

/** One fake module: the exports a landing verb needs, with the subject as its marker. */
function moduleFor(subject: string) {
	return {
		landCard: async () => ({ error: "not run" }),
		landSubject: () => subject,
		landScopeProblem: () => undefined,
		declaredSuites: () => [],
		suiteFileOf: () => "",
		openArena: async () => ({ error: "not opened" }),
		closeArena: async () => undefined,
		publish: async () => ({ error: "not published" }),
	};
}

describe("the landing verb's files", () => {
	test("are the files that decide a landing, and every one is on disk", () => {
		// `land.ts` decides the merge, `suite-declarations.ts` what it may delete, `land-subject.ts`
		// the words it is given, `land-arena.ts` the private checkout, `land-publish.ts` the push, and
		// `verb.ts` — last, because it spells this list — is the loader.
		expect(LANDING_SOURCES.map((path) => lastSegment(path))).toEqual([
			"land.ts",
			"suite-declarations.ts",
			"land-subject.ts",
			"land-arena.ts",
			"land-publish.ts",
			"verb.ts",
		]);
		for (const path of LANDING_SOURCES) expect(existsSync(path)).toBe(true);
	});

	test("digests every source in order, built here rather than taken from the function", () => {
		const expected = createHash("sha256");
		for (const path of LANDING_SOURCES) expected.update(readFileSync(path));
		expect(verbFingerprint()).toBe(expected.digest("hex"));
	});
});

describe("the verb a landing runs", () => {
	test("imports the modules the digest names, with the digest as the cache key", async () => {
		const specs: string[] = [];
		const loaded = await loadLandingVerb({
			sources: ["land.ts"],
			digest: () => "abc123",
			importModule: async (specifier) => {
				specs.push(specifier);
				return moduleFor("subject");
			},
		});
		if ("error" in loaded) throw new Error(loaded.error);
		// One specifier per module, each carrying the digest: the key is what makes a running process
		// evaluate a second copy.
		expect(specs).toHaveLength(5);
		for (const specifier of specs) {
			expect(specifier).toContain("?v=abc123");
			// Relative, because a relative specifier is resolved by the importing module: an absolute
			// URL is the form bun dedupes, so a digest in one would buy no second evaluation there.
			expect(specifier.startsWith("./")).toBe(true);
			expect(specifier.startsWith("file:")).toBe(false);
		}
		expect(specs.some((specifier) => specifier.includes("land.ts"))).toBe(true);
		expect(specs.some((specifier) => specifier.includes("land-subject.ts"))).toBe(true);
		expect(specs.some((specifier) => specifier.includes("suite-declarations.ts"))).toBe(true);
		expect(specs.some((specifier) => specifier.includes("land-arena.ts"))).toBe(true);
		expect(specs.some((specifier) => specifier.includes("land-publish.ts"))).toBe(true);
		expect(loaded.verb.landSubject({ id: "1", title: "", paths: [] })).toBe("subject");
	});

	test("a second call after the sources change runs the new modules, not a refusal", async () => {
		// The case the card exists for: one process, two landings, the tree changed between them.
		const byDigest = new Map([
			["one", moduleFor("old subject")],
			["two", moduleFor("new subject")],
		]);
		const specs: string[] = [];
		const load = (digest: string) =>
			loadLandingVerb({
				digest: () => digest,
				importModule: async (specifier) => {
					specs.push(specifier);
					const module = [...byDigest].find(([key]) => specifier.includes(`?v=${key}`))?.[1];
					if (module === undefined) throw new Error(`no module for ${specifier}`);
					return module;
				},
			});
		const first = await load("one");
		const second = await load("two");
		if ("error" in first) throw new Error(first.error);
		if ("error" in second) throw new Error(second.error);
		expect(first.verb.landSubject({ id: "1", title: "", paths: [] })).toBe("old subject");
		expect(second.verb.landSubject({ id: "1", title: "", paths: [] })).toBe("new subject");
		expect(specs.filter((specifier) => specifier.includes("?v=two"))).toHaveLength(5);
	});

	test("refuses rather than throws when a source cannot be read", async () => {
		const loaded = await loadLandingVerb({ digest: () => undefined });
		if (!("error" in loaded)) throw new Error("expected a refusal");
		expect(loaded.error).toContain("cannot start until they are readable");
		for (const path of LANDING_SOURCES) expect(loaded.error).toContain(`\`${path}\``);
	});

	test("refuses when a module cannot be imported", async () => {
		const loaded = await loadLandingVerb({
			digest: () => "abc",
			importModule: async () => {
				throw new Error("module exploded");
			},
		});
		if (!("error" in loaded)) throw new Error("expected a refusal");
		expect(loaded.error).toContain("could not load the landing verb's own modules");
		expect(loaded.error).toContain("module exploded");
	});
});
