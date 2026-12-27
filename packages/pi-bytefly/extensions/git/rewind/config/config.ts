/**
 * Configuration for the rewind extension.
 *
 * The `rewind` section of the shared `bytefly.json` (global then project,
 * project wins). Missing or
 * malformed documents are ignored, and every value is clamped to a safe range.
 */

import { clampInteger, stringList } from "@gavin-hu/pi-bytefly/lib/base/value.ts";
import { loadConfigSection } from "@gavin-hu/pi-bytefly/lib/host/config.ts";

export interface RewindConfig {
	/** Take one automatic snapshot per user prompt. Default: true. */
	autoSnapshots: boolean;
	/** Ref count kept per root; automatic and pre-restore safety snapshots both count. */
	max: number;
	/** Include untracked, non-ignored files in a snapshot. Default: true. */
	includeUntracked: boolean;
	/** Snapshot the current state before a restore, so a rewind is undoable. */
	safetySnapshot: boolean;
	/** Prune the oldest refs beyond `max` after an automatic snapshot. */
	autoPrune: boolean;
	/** Show a `↺ N` status chip while the session runs. */
	showStatus: boolean;
	/** Extra tool names to treat as mutating for automatic snapshots. */
	watch: string[];
	/** Tool names never to snapshot; the interactive question prompt is always excluded. */
	ignore: string[];
	/** Ref namespace for stored snapshots. */
	refNamespace: string;
}

export const DEFAULT_CONFIG: RewindConfig = {
	autoSnapshots: true,
	max: 20,
	includeUntracked: true,
	safetySnapshot: true,
	autoPrune: true,
	showStatus: true,
	watch: [],
	ignore: [],
	refNamespace: "refs/pi/rewind",
};

/** The only ref namespace rewind may list or delete under. */
const REF_NAMESPACE = /^refs\/pi\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/;

/** A trimmed namespace under `refs/pi/`, or the fallback for anything else. */
function namespaceOf(value: unknown, fallback: string): string {
	const raw = typeof value === "string" ? value.trim().replace(/\/+$/, "") : "";
	return REF_NAMESPACE.test(raw) ? raw : fallback;
}

/** Normalize one merged config object over the running base. */
export function normalizeConfig(raw: Record<string, unknown> | undefined, base: RewindConfig): RewindConfig {
	if (!raw) return base;
	return {
		autoSnapshots: typeof raw.autoSnapshots === "boolean" ? raw.autoSnapshots : base.autoSnapshots,
		max: clampInteger(raw.max, base.max, 1, 1000),
		includeUntracked: typeof raw.includeUntracked === "boolean" ? raw.includeUntracked : base.includeUntracked,
		safetySnapshot: typeof raw.safetySnapshot === "boolean" ? raw.safetySnapshot : base.safetySnapshot,
		autoPrune: typeof raw.autoPrune === "boolean" ? raw.autoPrune : base.autoPrune,
		showStatus: typeof raw.showStatus === "boolean" ? raw.showStatus : base.showStatus,
		watch: stringList(raw.watch, base.watch),
		ignore: stringList(raw.ignore, base.ignore),
		refNamespace: namespaceOf(raw.refNamespace, base.refNamespace),
	};
}

/** Load the effective config for a repository root. */
export function loadConfig(root: string): RewindConfig {
	return loadConfigSection(root, "rewind", DEFAULT_CONFIG, normalizeConfig);
}
