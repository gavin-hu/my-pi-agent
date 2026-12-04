/**
 * The write a resource row's `Space` makes, and the page its extension ships.
 *
 * The side pane prints facts a reader can act on, and the one it could not print
 * was where a toggle lands: a row carries a resolved resource, not a settings
 * entry, and the entry is built at write time — `picker/runtime.ts` calls the same
 * two `picker/resources.ts` functions this module calls. Keeping the construction
 * here, one pure function with its own suite, is what stops the pane from
 * describing a write that differs from the one `picker/toggle.ts` makes.
 *
 * Value-only: no host access and no file read. {@link docPage} takes the
 * `shipped` predicate rather than asking the disk, so the suite answers for it and
 * the caller resolves the packed directory once, the way `themes.ts` does.
 */

import { join } from "node:path";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { writeFileLabel } from "../../picker/pending.ts";
import { getPackageResourcePattern, getResourcePattern, getResourcePatternForScope } from "../../picker/resources.ts";
import type { ResourceItem, ResourceKind, WriteScope } from "../../picker/types.ts";

/** Pi's personal settings file, the document a Global write lands in. */
export const PI_SETTINGS_FILE = "settings.json";

/** Where the screen writes, as the pane receives it (`SidePaths` structurally). */
export interface WriteTargets {
	scope: WriteScope;
	cwd: string;
	agentDir: string;
	/** Where the project document lives — the checkout, not a worktree. */
	settingsRoot?: string;
}

/** What `Space` would write: the file, and the entry it adds to that file. */
export interface ResourceWrite {
	/** The scope's settings file, shortened the way the confirm notice shortens it. */
	file: string;
	/** The list entry a toggle adds, e.g. `extensions +extensions/plan/index.ts`. */
	entry: string;
}

/** The settings file a scope writes to. */
export function settingsFile(scope: WriteScope, targets: WriteTargets): string {
	return scope === "global"
		? join(targets.agentDir, PI_SETTINGS_FILE)
		: join(targets.settingsRoot ?? targets.cwd, CONFIG_DIR_NAME, PI_SETTINGS_FILE);
}

/**
 * The entry a toggle adds for `item`, and the file it lands in.
 *
 * A top-level resource is named in the kind's own list, relative to the scope's
 * settings base directory and prefixed `+`/`-`; a package resource is a filter
 * inside `packages`, named by its source and then its kind. The project scope of an
 * inherited resource is addressed by its own path, which is the one length
 * `getResourcePatternForScope` gives it.
 */
export function resourceWrite(
	item: ResourceItem,
	kind: ResourceKind,
	enabled: boolean,
	targets: WriteTargets,
): ResourceWrite {
	const sign = enabled ? "+" : "-";
	const file = writeFileLabel(targets.scope, settingsFile(targets.scope, targets), targets.settingsRoot ?? targets.cwd);
	if (item.metadata.origin === "package") {
		return { file, entry: `packages[${item.metadata.source}] ${kind} ${sign}${getPackageResourcePattern(item)}` };
	}
	const pattern =
		targets.scope === "project"
			? getResourcePatternForScope(item, "project", targets.cwd, targets.agentDir)
			: getResourcePattern(item, targets.cwd, targets.agentDir);
	return { file, entry: `${kind} ${sign}${pattern}` };
}

/** The page an extension ships, as the pack ships it, or `undefined` when it ships none. */
export function docPage(name: string, shipped: (name: string) => boolean): string | undefined {
	return shipped(name) ? `docs/extensions/${name}.md` : undefined;
}
