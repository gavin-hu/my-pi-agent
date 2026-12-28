/**
 * One file's text on one side of a comparison: the checkout's copy, or a git side's blob,
 * under the same byte and line caps, and the sentence a missing side owes.
 */

import { open } from "node:fs/promises";
import { join } from "node:path";
import type { RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import { isInsideReal } from "@gavin-hu/pi-bytefly/lib/host/real-path.ts";
import type { DiffSide } from "./modes.ts";
import type { DiffLine } from "./parse.ts";
import { NOT_A_REPOSITORY, NO_TEXT, notOnSide, type TextOutcome } from "./model.ts";

/**
 * How many `maxFileBytes` a git side may be before it is not read at all.
 *
 * `pi.exec` has no buffer of its own, so the size is asked for first (`git cat-file -s`) and a blob past
 * this multiple of the page's cap answers "truncated" without its bytes being fetched: a 200 MiB file
 * would otherwise be a hung page rather than a large one.
 */
const SIDE_READ_CEILING = 8;

/**
 * A file's lines under a byte cap, with the two facts a view owes: whether the bytes are
 * binary, and whether the cap cut it short. `undefined` when the file cannot be read — a
 * review lists paths git printed, and one of them may be gone.
 */
export async function readTextFile(
	abs: string,
	cap: number,
): Promise<{ lines: string[]; binary: boolean; truncated: boolean; totalLines?: number } | undefined> {
	let buffer: Buffer;
	let cut = false;
	try {
		const handle = await open(abs, "r");
		try {
			const info = await handle.stat();
			const size = Math.min(info.size, cap);
			cut = info.size > size;
			buffer = Buffer.alloc(size);
			await handle.read(buffer, 0, size, 0);
		} finally {
			await handle.close();
		}
	} catch {
		return undefined;
	}
	const text = buffer.toString("utf8");
	if (text.includes("\0")) return { lines: [], binary: true, truncated: false };
	const lines = text.split("\n");
	if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
	// A read the byte cap cut knows how much it showed and not how much there is, so the total
	// is absent rather than a partial count read as the whole file.
	return { lines, binary: false, truncated: cut, ...(cut ? {} : { totalLines: lines.length }) };
}

/** One side's bytes as the page's outcome: the same shape and the same caps for every side. */
export function textOutcome(
	read: { lines: string[]; binary: boolean; truncated: boolean; totalLines?: number },
	maxLines: number,
): TextOutcome {
	if (read.binary) return { kind: "text", lines: [], binary: true, truncated: false };
	const truncated = read.truncated || read.lines.length > maxLines;
	const lines: DiffLine[] = read.lines
		.slice(0, maxLines)
		.map((body, index) => ({ kind: "ctx", text: body, oldNo: index + 1, newNo: index + 1 }));
	return {
		kind: "text",
		lines,
		binary: false,
		truncated,
		...(read.totalLines === undefined ? {} : { totalLines: read.totalLines }),
	};
}

/** git's name for one path on one side: `:p` is the index, `rev:p` a commit's copy. */
function sideSpec(side: DiffSide, rel: string): string {
	return side.kind === "rev" ? `${side.ref}:${rel}` : `:${rel}`;
}

/** What one side-text read needs of its reader. */
export interface SideTextDeps {
	run: RunGit;
	root: string;
	maxFileBytes: number;
	maxLines: number;
	/** Outside a repository, or told `fromGit: false`: answer as a non-repository with no git spawn. */
	outside: () => boolean;
}

/** One path's whole text on one side, from the checkout or a git blob. */
export async function readSideText(deps: SideTextDeps, rel: string, side: DiffSide): Promise<TextOutcome> {
	if (side.kind === "tree") {
		const abs = join(deps.root, rel);
		if (!isInsideReal(deps.root, abs)) return { kind: "failed", message: NO_TEXT };
		const read = await readTextFile(abs, deps.maxFileBytes);
		return read === undefined ? { kind: "failed", message: NO_TEXT } : textOutcome(read, deps.maxLines);
	}
	if (deps.outside()) return { kind: "failed", message: NOT_A_REPOSITORY };
	const spec = sideSpec(side, rel);
	// The size first: `git show` of a huge blob is a hung page, and `pi.exec` has no buffer to stop it.
	const size = await deps.run(["cat-file", "-s", spec], { cwd: deps.root });
	if (size.code !== 0) return { kind: "failed", message: notOnSide(side) };
	const bytes = Number(size.stdout.trim());
	if (!Number.isFinite(bytes)) return { kind: "failed", message: notOnSide(side) };
	if (bytes > deps.maxFileBytes * SIDE_READ_CEILING) {
		return { kind: "text", lines: [], binary: false, truncated: true };
	}
	const shown = await deps.run(["show", spec], { cwd: deps.root });
	if (shown.code !== 0) return { kind: "failed", message: notOnSide(side) };
	const whole = Buffer.from(shown.stdout, "utf8");
	const cut = whole.byteLength > deps.maxFileBytes;
	const text = (cut ? whole.subarray(0, deps.maxFileBytes) : whole).toString("utf8");
	const lines = text.split("\n");
	if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
	return textOutcome(
		{ lines, binary: text.includes("\0"), truncated: cut, ...(cut ? {} : { totalLines: lines.length }) },
		deps.maxLines,
	);
}
