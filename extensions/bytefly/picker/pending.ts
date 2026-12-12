/**
 * One write that landed in a file and has not been applied: what changed, where it
 * went, and the file it went to.
 *
 * Both runtimes keep a list of these — the picker's for resources, the Settings
 * runtime's for preferences — and five surfaces read it: the row's verdict, the
 * header pair, the focused row's pane, the confirm that closes the screen, and the
 * notice a refused confirm leaves. One shape and one set of renderers, so those five
 * cannot name the same change three ways.
 *
 * Value-only: a type, a file label, and formatting over one.
 */

import { isAbsolute, relative } from "node:path";
import { posixPath } from "@gavin-hu/pi-bytefly/lib/base/path.ts";
import { shortenPath } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { WriteScope } from "./types.ts";

/** The three lists a write can come from, which the panel calls its sections. */
export type PendingSection = "extensions" | "skills" | "settings";

/** One unapplied write. */
export interface PendingWrite {
	/** The row's identity: its resource key, or a setting's id. */
	key: string;
	section: PendingSection;
	/** How the row is named on screen, e.g. `plan` or `Theme`. */
	label: string;
	scope: WriteScope;
	/** The file it landed in, as a person reads a path: `.pi/settings.json`. */
	file: string;
	/** The value before the write, and after it. */
	from: string;
	to: string;
}

/**
 * The file a write landed in, as the confirm and the notice print it: a project
 * write relative to the repository that owns it, a global one `~`-shortened.
 *
 * A path outside `root` keeps its absolute form rather than a row of `../`, because a
 * confirm line is read at a glance and `../../../..` names nothing.
 */
export function writeFileLabel(scope: WriteScope, path: string, root: string): string {
	if (scope === "project") {
		// One spelling on both branches: a label is a path a person reads, and `shortenPath` below
		// prints `/` on every platform. `isAbsolute` is the question `startsWith("/")` only answers
		// on POSIX — `relative` hands back `D:\elsewhere` for a root on another drive.
		const relativePath = posixPath(relative(root, path));
		if (relativePath !== "" && !relativePath.startsWith("..") && !isAbsolute(relativePath)) return relativePath;
	}
	return shortenPath(path);
}

/**
 * The list with `write` recorded, in the order the changes were made.
 *
 * Two rules, both about the list being the set of unapplied changes rather than a log:
 * a second change to the same row replaces the first, and a change that puts the row
 * back the way its own record says it started cancels it — so `Space` twice is an undo
 * here too, and the confirm never names a value that never reached the file.
 */
export function withPending(writes: readonly PendingWrite[], write: PendingWrite): PendingWrite[] {
	const rest = writes.filter((entry) => entry.key !== write.key || entry.section !== write.section);
	const previous = writes.find((entry) => entry.key === write.key && entry.section === write.section);
	if (previous !== undefined && previous.from === write.to) return rest;
	return [...rest, write];
}

/** One change as the confirm lists it: `plan on → off · .pi/settings.json (Project)`. */
export function pendingLine(write: PendingWrite): string {
	const where = write.scope === "project" ? "Project" : "Global";
	return `${write.label} ${write.from} → ${write.to} · ${write.file} (${where})`;
}

/** The confirm's body: one line per change, in the order they were made. */
export function pendingBody(writes: readonly PendingWrite[]): string {
	return writes.map(pendingLine).join("\n");
}

/** The names a refused confirm prints: `plan off, theme bytefly-light`. */
export function pendingSummary(writes: readonly PendingWrite[]): string {
	return writes.map((write) => `${write.label} ${write.to}`).join(", ");
}

/** The sentence a refused confirm leaves in the transcript, naming every write. */
export function pendingChangesNotice(writes: readonly PendingWrite[]): string {
	const count = writes.length;
	return `bytefly: ${count} change${count === 1 ? "" : "s"} saved (${pendingSummary(writes)}); /reload to apply`;
}

/** The focused row's line: the write that is waiting, as a transition. */
export function pendingTransition(write: PendingWrite): string {
	return `Pending ${write.from} → ${write.to}, saved, not applied`;
}

/** What closing the screen did with the writes waiting. */
export type ApplyOutcome = "applied" | "kept" | "nothing";

/**
 * Ask whether to apply the writes waiting, and say what happened.
 *
 * The seam is here rather than in the panel's command so one body answers for both: a
 * refusal prints the notice and reports `kept`, a confirmation empties the lists and
 * reports `applied`, and the caller does the reload — the one step that needs the host.
 */
export async function applyPending(options: {
	writes: readonly PendingWrite[];
	confirm(question: string, body: string): Promise<boolean>;
	notify(message: string): void;
	markApplied(): void;
}): Promise<ApplyOutcome> {
	const count = options.writes.length;
	if (count === 0) return "nothing";
	const confirmed = await options.confirm(
		`Reload to apply ${count} change${count === 1 ? "" : "s"}?`,
		pendingBody(options.writes),
	);
	if (!confirmed) {
		options.notify(pendingChangesNotice(options.writes));
		return "kept";
	}
	options.markApplied();
	return "applied";
}
