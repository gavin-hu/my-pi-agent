/**
 * The `Where` rail's text, pure.
 *
 * One line, label-first and glyph-free like the `Goal` and `Todos` rails above it:
 * `Where · ~/repo/my-pi-agent/.pi/worktrees/where-rail`. The label is the design system's
 * accent and the path its faint token, so the rail reads as the same family as the two
 * records it sits beside.
 *
 * The ladder is the width: the full path first, then the two forms `formatCwd` already
 * states (`~/project`, then `project`), then a clip. A path's informative end is its tail,
 * which is why the wide forms shorten from the front rather than cutting it off.
 *
 * {@link whereVisible} is the whole reason this surface is conditional. The directory is
 * worth a permanent row only where a reader can get it wrong: in a worktree, in a
 * subdirectory, or outside any repository. At the main checkout's own root the footer's
 * `⎇ branch`/`⑂ worktree` chips already name the place, and a row restating it every frame
 * is one a session pays for and never reads.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { formatCwd } from "../../../lib/base/text.ts";
import { SEPARATORS } from "../../../lib/surface/tui/glyphs.ts";
import { paint } from "../../../lib/surface/tui/tokens.ts";

/** The rail's label, in the family's loud part. */
export const WHERE_LABEL = "Where";

/** The three forms the rail steps through, widest first, with a repeated form dropped. */
const LEVELS = [0, 1, 2] as const;

/**
 * Whether the rail draws at all: the session is anywhere but the main checkout's root.
 *
 * `mainRoot` is `undefined` when nothing could answer — no repository, or a git read that
 * failed — and that is a `true`: a path with no checkout beside it is the only place fact
 * the window has.
 */
export function whereVisible(cwd: string, mainRoot: string | undefined): boolean {
	return mainRoot === undefined || cwd !== mainRoot;
}

/** The one line the rail draws for `cwd`, at the widest form that fits `width`. */
export function whereLine(cwd: string, home: string | undefined, theme: Theme, width: number): string {
	const target = Math.max(1, width);
	const head = `${paint(theme, "accent", WHERE_LABEL)}${paint(theme, "faint", SEPARATORS.item)}`;
	const forms = [...new Set(LEVELS.map((level) => formatCwd(cwd, home, level)))];
	const headWidth = visibleWidth(head);
	const fitting = forms.find((form) => headWidth + visibleWidth(form) <= target) ?? forms.at(-1) ?? "";
	return truncateToWidth(`${head}${paint(theme, "faint", fitting)}`, target, paint(theme, "faint", "…"));
}
