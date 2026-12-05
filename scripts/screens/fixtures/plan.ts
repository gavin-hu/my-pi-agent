/**
 * The plan the review screen shows, and the digests the previous review saw.
 *
 * A schema-2 plan, because that is what the tool writes: the body is the markdown a
 * person reads and the ledger below it is the machine's half, so the review reads this
 * file through `readPlanDocument` instead of falling back to a body no schema claims.
 *
 * Its `## Approach` section changed on this review, so exactly one section reads as
 * changed against the baseline. The body holds all eight sections in the order the
 * contract fixes, because the screen a reader meets here is the frame `write` refuses a
 * plan without — a screenshot of a shape the tool no longer accepts teaches the wrong one.
 */

import { renderLedger } from "../../../extensions/plan/ledger.ts";
import { sectionDigests } from "../../../extensions/plan/doc/digest.ts";
import { StoredPlan } from "../../../extensions/plan/plans.ts";
import { signatureMap } from "../../../extensions/plan/signature.ts";
import { repoStoreDir } from "../../../lib/shared/repo-key.ts";

/**
 * The plan the review screen shows, in the store the tool writes it to.
 *
 * The path used to sit in the checkout (`.pi/plans/`), which nothing writes any more; the store is
 * `<agent-dir>/repos/<id>/plans`, so the screen prints the `~` form of one file there.
 */
const PLAN_STORE = repoStoreDir("/home/u/.pi/agent", "8872d3adda0e", "plans");
const PLAN_FILE = "2026-10-18-1430-plan-review-change-marks.md";
export const PLAN_PATH = `${PLAN_STORE}/${PLAN_FILE}`;

/** The markdown a person reads: the plan's sections, and the machine's half left off. */
const PLAN_BODY = [
	"# Plan review: mark the sections that changed",
	"",
	"## Outcome",
	"",
	"Show a returning reviewer what changed since the last review, without leaving the plan review screen.",
	"",
	"## Context",
	"",
	"- The body renders through Pi's `Markdown`, so headings, lists, and code already match the rest.",
	"- What is missing for a second review is the notice that a section was revised, and a position readout.",
	"",
	"## Not doing",
	"",
	"- No transcript change: the approved-plan preview draws plain text and has no margin to mark.",
	"",
	"## Changes",
	"",
	"### Review screen",
	"",
	"The scroll row on a second review:",
	"",
	"```",
	"▰▰▰▰▰▱▱▱▱▱ 52%  ≡ Approach · changed  lines 12–31 of 42", // allow:glyph: a quoted plan document, not a chip
	"```",
	"",
	"## Risks",
	"",
	"- A re-wrapped paragraph flags its section — the digest is over the parser's words, so it does not.",
	"",
	"## Verification",
	"",
	"- A second review marks one section and draws the gauge — run: `bun test extensions/plan`",
	"- The tree passes its own gates — run: `bun run check`",
	"",
	"## Approach",
	"",
	"- [x] Persist the per-section digests of the reviewed plan with the approval",
	"  - `runtime.ts` already persists the mode entry; this adds one field to it.",
	"- [x] Diff the new plan against them and mark every heading that changed",
	"- [x] Draw the scroll gauge from the shared kit, with `n`/`p` section jumps",
	"- [ ] Mark changed headings in the section label",
	"- [ ] Cover a second review in `tui.test.ts`",
	"",
	"## File changes",
	"",
	"- ~ `extensions/plan/render/tui.ts` — the notice, the gauge and the section label",
	"- ~ `extensions/plan/review/model.ts` — the changed sections and their positions",
].join("\n");

/**
 * The plan as the review reads it: the body, then the ledger a write would have left.
 *
 * The digests are `signatureMap`'s, the same function that signs a plan for approval, so
 * the machine half names this body's real sections rather than plausible hex.
 */
export const PLAN_CONTENT = `${PLAN_BODY}\n\n${renderLedger({
	schema: 2,
	revision: 2,
	sections: signatureMap(PLAN_BODY),
	deviations: [],
})}`;
export const PLAN: StoredPlan = {
	path: PLAN_PATH,
	relativePath: `${PLAN_STORE.replace("/home/u", "~")}/${PLAN_FILE}`,
	content: PLAN_CONTENT,
	bytes: Buffer.byteLength(PLAN_CONTENT),
};
/**
 * The digests the previous review saw: the same plan before its two newest
 * steps, so exactly one section — `## Approach` — reads as changed.
 */
export const PLAN_BASELINE = sectionDigests(
	PLAN_BODY.replace(
		"- [ ] Mark changed headings in the section label\n- [ ] Cover a second review in `tui.test.ts`\n",
		"",
	),
);
