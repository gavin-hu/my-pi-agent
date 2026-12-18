/**
 * The files a plan names: the marks on its surfaces, the section composed from them, and the close's
 * difference from the list.
 *
 * One responsibility, split out of `contract.ts` when the section rules and the file list together
 * crossed the 600-line bar. A surface states the change and the files it lands in; everything that
 * reads those paths — the composer's source, the declared list, the deviation a landing records —
 * reads them here. Value-only, like the table it left behind: the caller brings the body.
 *
 * `contract.ts` re-exports what it used to own, so a caller that imported a path from the section
 * rules keeps importing it from there.
 */

import { itemsOf, lineAttributeOf, sectionBodyOf } from "./scan.ts";
import { sectionTitle } from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";

/**
 * A `## File changes` line: the marker, then the path — backticked, or the first run of non-space.
 *
 * Both forms are read because the refusal, the contract row and the page all say "then the path",
 * and three voices that never name the markup cannot require it (#1434). A path with a space is
 * backticked; a bare one stops where the space is, which is the one caveat the form carries.
 */
const FILE_MARK = /^[-*+]\s+`?([+~−-])`?\s+(?:`([^`]+)`|([^\s`]+))/;

/** A line that opens with a marker and names nothing after it: the path is what it lacks. */
const MARKER_ONLY = /^[-*+]\s+`?([+~−-])`?\s*$/;

/** One entry of a `— files:` value: a marker, then a bare or backticked path. */
const FILE_MARK_ITEM = /^([+~−-])\s+(?:`([^`]+)`|(\S+))$/;

/** One malformed `— files:` line: where it sits and the words it carried. */
export interface MalformedFileMark {
	/** 0-based source line within the text read. */
	line: number;
	/** The line's trimmed words, as written. */
	text: string;
	/** Whether this is a second `— files:` line rather than a broken entry. */
	second?: true;
}

/** One parsed entry of a `— files:` line: the mark and the concrete file path. */
function fileMarkItem(part: string): { mark: string; path: string } | undefined {
	const trimmed = part.trim();
	// Entries are `·`-separated; a comma cannot join two of them.
	if (trimmed.includes(",")) return undefined;
	const item = FILE_MARK_ITEM.exec(trimmed);
	if (item === null) return undefined;
	const path = item[2] ?? item[3];
	if (path === undefined || path === "" || path.endsWith("/") || path === "." || path === "..") return undefined;
	return { mark: item[1] ?? "~", path };
}

/** Whether a line under a `— files:` attribute is a nested bullet rather than the next block. */
function nestedBulletAfter(lines: readonly string[], at: number): boolean {
	const next = lines[at + 1];
	return next !== undefined && /^\s*[-*+]\s+/.test(next);
}

/** One file a plan named, and the section that named it. */
export interface MarkedFile {
	/** `~` changed, `+` added, `−` removed: the markers `## File changes` takes too. */
	mark: string;
	/** Root-relative path, as the surface wrote it. */
	path: string;
	/** The heading of the section that named it. */
	surface: string;
}

/** Whether one `## File changes` item says what happens to which file. */
export function isFileLine(item: { raw: string }): boolean {
	return FILE_MARK.test(`- ${item.raw}`);
}

/** Whether an item opens with a marker and names no file after it. */
export function isMarkerOnly(item: { raw: string }): boolean {
	return MARKER_ONLY.test(`- ${item.raw}`);
}

/**
 * The files one surface names, from its `— files:` attribute: `~ a.ts · + b.ts`.
 *
 * The line is the surface's own body, beside the `— medium:` that says how the change is drawn, so
 * a surface states its change and the files it lands in one place. A path with a space is
 * backticked; the marker is the one `## File changes` takes, so the section composed from these is
 * the marks with nothing added.
 */
export function filesMarkOf(text: string): Array<{ mark: string; path: string }> {
	const files: Array<{ mark: string; path: string }> = [];
	for (const line of text.split("\n")) {
		const attribute = lineAttributeOf(line.trim());
		if (attribute?.key !== "files" || attribute.value === undefined) continue;
		for (const part of attribute.value.split("·")) {
			const item = fileMarkItem(part);
			if (item !== undefined) files.push(item);
		}
	}
	return files;
}

/**
 * The `— files:` lines a writer got wrong: a mark with no valid entry list.
 *
 * The parser above skips what it cannot read, because a lookup has no answer for a broken line;
 * this reader keeps those lines so the write gate can name them with their number and words.
 */
export function malformedFileMarks(text: string): MalformedFileMark[] {
	const malformed: MalformedFileMark[] = [];
	const lines = text.split("\n");
	let seen = 0;
	lines.forEach((line, index) => {
		const trimmed = line.trim();
		const attribute = lineAttributeOf(trimmed);
		if (attribute?.key !== "files") return;
		seen += 1;
		if (seen > 1) {
			malformed.push({ line: index, text: trimmed, second: true });
			return;
		}
		const parts = attribute.value?.split("·");
		const valid =
			parts !== undefined &&
			parts.length > 0 &&
			parts.every((part) => fileMarkItem(part) !== undefined) &&
			!nestedBulletAfter(lines, index);
		if (!valid) malformed.push({ line: index, text: trimmed });
	});
	return malformed;
}

/**
 * Every file the plan names, with the section that named it, in path order.
 *
 * The marks sit under `## Context` — the brief's "Target Files" — so the plan
 * says which files it touches once, beside what exists, rather than a second time in a section of
 * its own. Path order rather than mark order, because this is what `## Files` is composed
 * from: the same marks have to compose the same section however the writer ordered them.
 */
export function markedFiles(body: string): MarkedFile[] {
	const marks = filesMarkOf(sectionBodyOf(body, "context") ?? "");
	return marks
		.map((file) => ({ ...file, surface: sectionTitle("context") }))
		.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * The paths a plan's `## File changes` section names, in file order.
 *
 * The close compares this with the merge's own list, so what a plan promised to touch and what it
 * actually touched are the same fact told twice — the prediction is signed with its section, the
 * record is written beside it. A plan this build wrote carries its files on the surfaces, and the
 * section is composed from those marks, so the fallback is for a file written by hand or refined
 * before the composition: the written section wins while it says anything.
 */
export function declaredFiles(body: string): string[] {
	const written = writtenFiles(body);
	return written.length > 0 ? written : markedFiles(body).map((file) => file.path);
}

/** The paths a written `## File changes` section names, in file order. */
export function writtenFiles(body: string): string[] {
	const section = sectionBodyOf(body, "files");
	if (section === undefined) return [];
	return itemsOf(section)
		.map((item) => {
			const match = FILE_MARK.exec(`- ${item.raw}`);
			return match?.[2] ?? match?.[3] ?? "";
		})
		.filter((path) => path !== "");
}

/**
 * A landing's difference from the list its plan declared, as one deviation, or undefined when the
 * two agree — or when the plan declared nothing to compare.
 *
 * Named paths on both sides, because "a deviation" a person cannot act on is a line they learn to
 * skip: the sentence says which files the landing added and which the plan never touched.
 *
 * `surfaces` is the plan's own marks, and passing it — even empty — is what makes the row answer
 * "who promised this": the surface that named the path, or the fact that no surface did. A caller
 * that leaves it out gets the bare paths, which is what a plan written before the marks earns.
 */
export function filesDeviation(
	declared: readonly string[],
	landed: readonly string[],
	sha: string,
	surfaces?: readonly MarkedFile[],
): { section: string; did: string; because: string } | undefined {
	if (declared.length === 0) return undefined;
	const undeclared = landed.filter((path) => !declared.includes(path));
	const untouched = declared.filter((path) => !landed.includes(path));
	if (undeclared.length === 0 && untouched.length === 0) return undefined;
	/** A path, and the surface that named it when the plan's marks were read. */
	const named = (path: string): string => {
		if (surfaces === undefined) return path;
		const surface = surfaces.find((file) => file.path === path);
		return `${path} (${surface === undefined ? "no surface claimed it" : `promised by ## ${surface.surface}`})`;
	};
	const parts = [
		undeclared.length === 0
			? ""
			: `landed ${undeclared.length} file(s) the plan did not declare: ${undeclared.map(named).join(", ")}`,
		untouched.length === 0
			? ""
			: `left ${untouched.length} file(s) of the plan untouched: ${untouched.map(named).join(", ")}`,
	].filter((part) => part !== "");
	return { section: sectionTitle("files"), did: parts.join("; "), because: `the diff of merge ${sha.slice(0, 7)}` };
}

/**
 * The argv that names the files a landing touched.
 *
 * `-m` because a merge carries no diff without it: `git show --name-only` on a `--no-ff` merge
 * prints nothing, which is how a close came to record every declared file as untouched (#1416).
 * `--first-parent` because a landing's delta is its first parent's — the other parent is the trunk
 * as it stood, so a conflict resolution that pulled a trunk file in is not the card's own work.
 */
export function LANDING_FILES_ARGV(sha: string): string[] {
	return ["show", "-m", "--first-parent", "--name-only", "--format=", sha];
}
