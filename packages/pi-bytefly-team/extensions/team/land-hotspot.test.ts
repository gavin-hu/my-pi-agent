/**
 * The landing proof's one hotspot, as a suite of its own: `test/suite-manifest.ts`.
 *
 * It is the only file a landing may delete a line from, and only when the suite that line declared
 * left the tree — the layout gate requires a removed suite's line to go with it. So the proof judges
 * the deletion by the declarations the merge stopped making, never by the lines a diff removed: the
 * layout gate requires a removal to delete its line, so a group can sit on one line as
 * `"web-access": ["fetch/extract", "fetch/schema"],` and a line's first quoted string is the group's
 * key, while reading the diff's prose answers the wrong question in both directions (#905). A line
 * whose suite the merge still carries is a rewritten record, and the landing discards the merge.
 *
 * Split from `land.test.ts` when the wrapped-group cases arrived: this block was the part growing,
 * and the suite that owned it was 16 lines from the 400-line bar. The landing writes no changelog and
 * publishes the one ref it names, so no case here scripts a `CHANGELOG.md` read.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { declaredSuites, suiteFileOf } from "./card/suite-declarations.ts";
import {
	declaredRootSuites,
	declaredSuiteFiles,
	EXTENSION_SUITES,
	LIB_SUITES,
	ROOT_SUITES,
	SCRIPT_SUITES,
} from "../../../../test/suite-manifest.ts";
import { BASE, cleanLanding, landingWith, MERGE, PUSH } from "../../../../test/helpers/land-git.ts";

/**
 * A landing that changes the suite manifest: the two texts the proof reads, and the merge's tree.
 *
 * Each read is keyed by its whole argument, because the proof reads the base's copy of the file and
 * then the merge's, and the two answers are different texts.
 */
function manifestLanding(options: { before: string; after?: string; files: readonly string[] }) {
	const gone = options.after === undefined;
	return cleanLanding({
		// One line changed in the manifest, and nothing else: the numstat is what sends the proof to
		// the two reads below. A deleted manifest shows its line as a pure deletion.
		"diff --numstat": { stdout: `${gone ? "0\t1" : "1\t1"}\ttest/suite-manifest.ts\n` },
		[`show ${BASE}:test/suite-manifest.ts`]: { stdout: options.before },
		[`show ${MERGE}:test/suite-manifest.ts`]: gone
			? { code: 128, stderr: "fatal: path 'test/suite-manifest.ts' does not exist in 'HEAD'\n" }
			: { stdout: options.after ?? "" },
		"ls-tree -r": { stdout: `${options.files.join("\n")}\n` },
	});
}

/** A manifest declaring these stems, one per line, as the file spells an unwrapped group. */
function manifest(stems: readonly string[]): string {
	const entries = stems.map((stem) => `\t\t"${stem}",`).join("\n");
	return `export const EXTENSION_SUITES: Record<string, readonly string[]> = {\n\tbytefly: [\n${entries}\n\t],\n};\n`;
}

/** A manifest with these groups, as the file spells a key (quoted or not) and its stems. */
function groupedManifest(groups: Readonly<Record<string, readonly string[]>>): string {
	const body = Object.entries(groups)
		.map(([key, stems]) => {
			const name = /^[A-Za-z_$][\w$]*$/.test(key) ? key : `"${key}"`;
			return `\t${name}: [${stems.map((stem) => `"${stem}"`).join(", ")}],`;
		})
		.join("\n");
	return `export const EXTENSION_SUITES: Record<string, readonly string[]> = {\n${body}\n};\n`;
}

/** The head of both wrapped-group manifests below: one group, on one line either side. */
const WRAPPED_HEAD = "export const EXTENSION_SUITES: Record<string, readonly string[]> = {\n\t";

describe("the landing proof's suite-manifest hotspot", () => {
	test("lands a suite's removal, whose declaration goes and whose file the merge is without", async () => {
		// #903's shape: `footer/budget` leaves the tree, so its declaration leaves the manifest and
		// `panel/settings-scope` takes the slot. The layout gate requires both directions, so the
		// deletion is the suite's own removal rather than an overwritten record.
		const { git, answer } = landingWith(
			manifestLanding({
				before: manifest(["footer/budget", "footer/footer"]),
				after: manifest(["footer/footer", "panel/settings-scope"]),
				files: ["extensions/bytefly/footer/footer.test.ts", "extensions/bytefly/panel/settings-scope.test.ts"],
			}),
		);
		expect(await answer).toMatchObject({ merge: MERGE, published: "origin main" });
		expect(git.argv("reset")).toEqual([]);
		expect(git.argv("push")).toEqual([PUSH]);
	});

	test("discards a dropped declaration whose suite the merge still carries", async () => {
		// The rewrite the hotspot exists for: another card's record dropped while its subject lives.
		// The refusal names the stem and the file it found, so a reader can see which side is wrong.
		const { git, answer } = landingWith(
			manifestLanding({
				before: manifest(["footer/budget", "footer/footer"]),
				after: manifest(["footer/footer"]),
				files: ["extensions/bytefly/footer/budget.test.ts", "extensions/bytefly/footer/footer.test.ts"],
			}),
		);
		const result = await answer;
		if (!("error" in result)) throw new Error("expected the landing to be refused");
		expect(result.error).toContain('"footer/budget" (extensions/bytefly/footer/budget.test.ts)');
		expect(result.error).toContain("the merge was discarded");
		expect(git.argv("reset")).toEqual([]);
		expect(git.argv("push")).toEqual([]);
	});

	test("lands a rename whose old stem another group also spells", async () => {
		// #992's shape, which blocked the landing: `presence` leaves `session-bus` for `record`, and
		// `wechat` declares the stem `conversation/presence` — a different declaration that happens to
		// end with the same file basename. The group is what decides which file answers.
		const { git, answer } = landingWith(
			manifestLanding({
				before: groupedManifest({ "session-bus": ["presence", "record"], wechat: ["conversation/presence"] }),
				after: groupedManifest({ "session-bus": ["record"], wechat: ["conversation/presence"] }),
				files: ["extensions/session-bus/record.test.ts", "extensions/wechat/conversation/presence.test.ts"],
			}),
		);
		expect(await answer).toMatchObject({ merge: MERGE });
		expect(git.argv("reset")).toEqual([]);
	});

	test("discards a declaration dropped while its own group's file survives", async () => {
		// The bias the fix must keep: the stem is gone from `session-bus` and its file is still in the
		// merge — a rewritten record, whatever another group declares.
		const { git, answer } = landingWith(
			manifestLanding({
				before: groupedManifest({ "session-bus": ["presence"], wechat: ["conversation/presence"] }),
				after: groupedManifest({ wechat: ["conversation/presence"] }),
				files: ["extensions/session-bus/presence.test.ts", "extensions/wechat/conversation/presence.test.ts"],
			}),
		);
		const result = await answer;
		if (!("error" in result)) throw new Error("expected the landing to be refused");
		expect(result.error).toContain('"presence" (extensions/session-bus/presence.test.ts)');
		expect(git.argv("reset")).toEqual([]);
		expect(git.argv("push")).toEqual([]);
	});

	test("lands a manifest deleted outright, which retains no declaration to judge", async () => {
		// #1765's shape: the manifest leaves the tree whole. `show <merge>:test/suite-manifest.ts`
		// fails because the file is gone, and that deletion is the record stopping, not a rewrite.
		const { git, answer } = landingWith(
			manifestLanding({
				before: manifest(["footer/budget", "footer/footer"]),
				files: ["extensions/bytefly/footer/footer.test.ts"],
			}),
		);
		expect(await answer).toMatchObject({ merge: MERGE, published: "origin main" });
		expect(git.argv("reset")).toEqual([]);
		expect(git.argv("push")).toEqual([PUSH]);
	});

	test("reads a note inside the manifest as a note, not as a declaration", async () => {
		// A note may hold the brackets the scan is looking for. Without comment state the group's
		// array ends at the `]` in the note, so the declaration it held reads as nothing, no removal
		// is seen, and the deletion below is allowed — the silent direction.
		const before = [
			"export const EXTENSION_SUITES: Record<string, readonly string[]> = {",
			"\t// a group is written `key: [` in this file",
			'\t"session-bus": [ // this ] closes nothing',
			'\t\t"presence",',
			"\t],",
			'\twechat: ["conversation/presence"], /* a block note with ] too */',
			"};",
			"",
		].join("\n");
		const after = before.replace('\t\t"presence",\n', "");
		const { git, answer } = landingWith(
			manifestLanding({
				before,
				after,
				files: ["extensions/session-bus/presence.test.ts", "extensions/wechat/conversation/presence.test.ts"],
			}),
		);
		const result = await answer;
		if (!("error" in result)) throw new Error("expected the landing to be refused");
		expect(result.error).toContain('"presence" (extensions/session-bus/presence.test.ts)');
		expect(git.argv("push")).toEqual([]);
	});

	test("reads the manifest this repository ships, and resolves it to the layout's own paths", () => {
		// The copy of the four shapes is bound to the original here: the guard's reader and resolver
		// must reproduce `declaredSuiteFiles` and `declaredRootSuites` from the same text, or the two
		// readers have drifted and only this case notices.
		const text = readFileSync(new URL("../../../../test/suite-manifest.ts", import.meta.url), "utf8");
		const declared = declaredSuites(text);
		if (declared === undefined) throw new Error("the guard could not read the manifest it ships with");
		const paths = new Set(declared.map((entry) => suiteFileOf(entry.owner, entry.stem)));
		const expected = [...declaredSuiteFiles(), ...declaredRootSuites()];
		expect([...paths].filter((path) => !expected.includes(path))).toEqual([]);
		expect(expected.filter((path) => !paths.has(path))).toEqual([]);
		const count =
			Object.values(EXTENSION_SUITES).reduce((total, stems) => total + stems.length, 0) +
			LIB_SUITES.length +
			SCRIPT_SUITES.length +
			ROOT_SUITES.length;
		expect(declared).toHaveLength(count);
	});

	test("discards a landing when the manifest's groups cannot be read", async () => {
		// A guard that cannot read the layout must not allow a deletion: this base's object never
		// closes, so no declaration can be attributed and the landing refuses instead of reading the
		// file as declaring nothing.
		const before =
			'export const EXTENSION_SUITES: Record<string, readonly string[]> = {\n\tbytefly: [\n\t\t"footer/budget",\n\t],\n';
		const { git, answer } = landingWith(manifestLanding({ before, after: before, files: [] }));
		const result = await answer;
		if (!("error" in result)) throw new Error("expected the landing to be refused");
		expect(result.error).toContain("could not read the groups test/suite-manifest.ts declares");
		expect(git.argv("reset")).toEqual([]);
		expect(git.argv("push")).toEqual([]);
	});

	test("lands a suite added to a wrapped group, which loses no declaration", async () => {
		// #898's shape: a group that is already one line gains a stem. The line is deleted and
		// replaced, and no declaration went, so nothing was removed — a rule reading the diff's first
		// quoted string would have taken `"web-access"` for a stem.
		const { git, answer } = landingWith(
			manifestLanding({
				before: `${WRAPPED_HEAD}"web-access": ["fetch/extract"],\n};\n`,
				after: `${WRAPPED_HEAD}"web-access": ["fetch/extract", "fetch/schema"],\n};\n`,
				files: ["extensions/web-access/fetch/extract.test.ts", "extensions/web-access/fetch/schema.test.ts"],
			}),
		);
		expect(await answer).toMatchObject({ merge: MERGE });
		expect(git.argv("reset")).toEqual([]);
	});

	test("discards a suite dropped from a wrapped group whose file the merge still has", async () => {
		// The hole the reflow case hides: the same line, one stem lighter, with its file still in
		// the merge. Reading the line's first quoted string saw the key and missed the removal.
		const { git, answer } = landingWith(
			manifestLanding({
				before: `${WRAPPED_HEAD}"web-access": ["fetch/extract", "fetch/schema"],\n};\n`,
				after: `${WRAPPED_HEAD}"web-access": ["fetch/extract"],\n};\n`,
				files: ["extensions/web-access/fetch/extract.test.ts", "extensions/web-access/fetch/schema.test.ts"],
			}),
		);
		const result = await answer;
		if (!("error" in result)) throw new Error("expected the landing to be refused");
		expect(result.error).toContain('"fetch/schema" (extensions/web-access/fetch/schema.test.ts)');
		expect(result.error).toContain("the merge was discarded");
		expect(git.argv("push")).toEqual([]);
	});
});
