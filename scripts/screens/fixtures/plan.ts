/**
 * The plan the review screen shows, and the digests its approval stamped.
 *
 * A real plan from this repository's store — the 0.33.0 release plan — carried line for line,
 * because the screen a reader meets here should be the frame a person actually writes: eight
 * ordered sections, a `## Changes` with its surfaces, an `## Approach` checklist, and a
 * `## Definition of Done` whose first line states what the release keeps. Its ledger is the plan's own
 * revision and digests, and the baseline is what its approval stamped, so the review draws a
 * plan signed as it stands rather than an invented section marked changed.
 *
 * The path is the fixture's: the store under the fake home, and the plan's own file name, so the
 * screen prints a `~` form and `scripts/fixture-parity.test.ts` still holds it to the layout the
 * tool writes. Nothing of the maintainer's agent directory is in the fixture.
 */

import { renderLedger } from "@gavin-hu/pi-bytefly/extensions/plan/ledger.ts";
import { sectionDigests } from "@gavin-hu/pi-bytefly/extensions/plan/doc/digest.ts";
import { StoredPlan } from "@gavin-hu/pi-bytefly/extensions/plan/plans.ts";
import { signatureMap } from "@gavin-hu/pi-bytefly/extensions/plan/signature.ts";
import { repoStoreDir } from "@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts";

/**
 * The plan the review screen shows, in the store the tool writes it to.
 *
 * The store is `<agent-dir>/repos/<id>/plans` — the shape `repoStoreDir` owns — so the screen
 * prints the `~` form of one file there and no checkout path is in the picture.
 */
const PLAN_STORE = repoStoreDir("/home/u/.pi/agent", "8872d3adda0e", "plans");
const PLAN_FILE = "2026-12-05-2351-release-0-33-0-merge-main-tag-release-dispatch.md";
export const PLAN_PATH = `${PLAN_STORE}/${PLAN_FILE}`;

/** The markdown a person reads — the plan's body, its ledger left off. */
const PLAN_BODY = [
	"# Release 0.33.0: merge main, tag, release, dispatch",
	"",
	"## Goal",
	"",
	"`v0.33.0` is tagged on `main`, its GitHub release carries the 0.33.0 changelog section,",
	"and the publish dispatch has run \u2014 with `origin/main`'s six new landings merged into the",
	"release branch first, every picture recaptured on that merge, and `bun run check:all`",
	"green on the tree the tag names.",
	"",
	"\u2014 not-doing: no re-cut of the 0.33.0 section: the curated six themes stand, and the merge adds no",
	"  release bullet of its own.",
	"\u2014 not-doing: no fix to `sync:changelog`'s archive blindness (1,192 cards in `archive/`), which is",
	"  its own card; this release's section was derived by reading both piles once.",
	"\u2014 not-doing: no extension of main's new gate registry beyond what the merge needs to be green.",
	"\u2014 not-doing: no work on the transcript fixture's leftover `billing-other`/`ops-*` names — the",
	"  hero's blocks still draw that board, and bringing it to the snapshot is a card of its own.",
	"\u2014 not-doing: no force-push of `main`, no tag move after a dispatch, no publish from a turn.",
	"",
	"## Context",
	"",
	"- The branch `worktree-release-0.33.0` holds seven commits: the cut (`version` 0.33.0,",
	"  the six-theme section, the four pins, the hero at v0.33.0), the version poster, the hero",
	"  as the seat's turn, the board pictures renamed to the team's names and then rebuilt from",
	"  this repository's own board, and the changelog canary fix a cut needs.",
	"- `origin/main` moved to `fa412368a`, six landings past the merge-base `8026cdce6`:",
	"  #1400 (the fixture-parity gate, plan **names** instead of slugs, a plan store inside the",
	"  temp directory), #1399 (`dockSlot` and the footer rows), #1397/#1396 (fixture and script",
	"  curation), plus recaptured screens and tool pictures.",
	"- The overlap is the whole change: `scripts/tools/fixtures/board-store.ts` and `board.ts`",
	"  (both sides rewrote them), `scripts/screenshots.test.ts` (both sides), its ledger row",
	"  (both sides landed on **681**), `scripts/screens/frames.json`, `assets/screens/*`,",
	"  `assets/tools/*`, `docs/assets/screens/*`.",
	"- `origin/main`'s gate is now `test/gates/`: `test/module-sizes.test.ts`,",
	"  `test/suite-sizes.test.ts`, `test/conventions.test.ts` and eleven other root suites are",
	"  gone, replaced by `test/gates/rules/*` behind one registry and `test/helpers/ratchet.ts`.",
	"- `bun run check:all` on the branch: 10,135 tests across 740 files, one red \u2014",
	"  `release consistency > the newest git tag is the package version` \u2014 which this card's",
	"  tag answers and nothing else does.",
	"- A publish is irreversible and public: it runs only on a dispatch the user approves for",
	"  that run (`CONTRIBUTING.md#release`, and approval for an earlier release never carries).",
	"",
	"\u2014 files: ~ `scripts/tools/fixtures/board-store.ts` \u00b7 ~ `scripts/tools/fixtures/board.ts` \u00b7 ~ `scripts/screenshots.test.ts` \u00b7 ~ `scripts/screens/frames.json`",
	"",
	"## Changes",
	"",
	"### The merge",
	"",
	"- `git merge origin/main` on the branch, then resolve by keeping main's rules and this",
	"  branch's data: `fixturePlanName(title)` and the temp plan store from main, the snapshot's",
	"  cards, owners and contract lines from this branch.",
	"- `scripts/tools/fixtures/board-store.ts`: main's `planOf` by lane, `fixturePlanName` and",
	'  `join(directory, "plans")`, with `FIXTURE_CARDS` as the snapshot (9 cards, 5 owners).',
	"- `scripts/tools/fixtures/board.ts`: main's plan names, this branch's gavin/jack labels.",
	"- `scripts/screenshots.test.ts` and `test/ledger/scripts/screenshots.ts`: land at or under",
	"  **681** lines, since the row may only fall and both sides already sit on it.",
	"",
	"### The pictures",
	"",
	"- Recapture on the merged tree, because #1399 changes the frame the footer draws and #1400",
	"  changes what a card records: `chrome` (v0.33.0, lead mode), `board`, `team`,",
	"  `card-dialog`, the ten board/card tool blocks, the gallery sheet, then `bun run sync:docs`.",
	"- `assets/tools` must equal the fixture set exactly \u2014 main's parity gate compares the two",
	"  sets, so a picture left by the merge is a red sweep rather than cosmetic drift.",
	"",
	"### The release",
	"",
	"- `bun run check:all` on the merge; merge the branch into `main` with `--no-ff`.",
	'- `git tag -a v0.33.0 -m "v0.33.0"` and **one** push of the tag with `main`.',
	"- `bun run report:notes 0.33.0 > section.md`, `gh release create v0.33.0 --title 0.33.0",
	"  --notes-file section.md`, `rm section.md`.",
	"- `gh workflow run publish.yml -f version=0.33.0 -f confirm=0.33.0` only on the user's",
	"  approval for that run, then `gh run watch`.",
	"- `card advance 1352` to `done`, naming the merge the chain cannot name.",
	"",
	"## Risks",
	"",
	"- **A hand-resolved fixture can photograph a board the tools refuse**: the seed goes through",
	"  the shipped doors and throws, so a bad resolution fails the capture instead of drawing a",
	"  board nobody would recognise.",
	"- **The tag is irreversible**: a broken tagged tree is the next version unless nothing has",
	"  been published, so the sweep must be green on the merge before the tag exists.",
	"- **`screenshots.test.ts` may exceed its 681-line row** once both sides' edits land together;",
	"  it must be trimmed to fit rather than raised.",
	"- **The publish dispatch is the point of no return**: an earlier approval does not carry,",
	"  and a developer-machine publish fails rather than shipping unsigned.",
	"- **The landing is the seat's act**, and gavin holds the seat (leased, minutes at a time):",
	"  `card land` refuses from a worktree, so the land happens from the main checkout, or the",
	"  seat is handed over first.",
	"- **A stale hero is a lie about the version**: the hero prints the package version, so it",
	"  is recaptured after the merge and before the tag.",
	"",
	"## Verification",
	"",
	"\u2014 keeps: `main`'s newest tag `v0.32.0` with no 0.33.0 section in a release \u2192 `v0.33.0` newest and its release body the 0.33.0 section.",
	"",
	"- [ ] `bun run check:all` on the merge is green except `the newest git tag is the package",
	"  version`, which the tag answers. \u2014 run: `bun run check:all`",
	"- [ ] `bun run report:notes 0.33.0` prints the section and exits 0, so a mistyped version fails",
	"  before `gh` runs. \u2014 run: `bun run report:notes 0.33.0`",
	"- [ ] `v0.33.0` is the newest tag, it points at `main`'s HEAD, and it is pushed. \u2014 run: `git tag --list 'v0.33*'`",
	"- [ ] `gh release view v0.33.0 --json body,tagName` shows the tag and the section. \u2014 run: `gh release view v0.33.0`",
	"- [ ] `npm view` reports `0.33.0` once the dispatch completes. \u2014 run: `npm view @gavin-hu/my-pi-agent version`",
	"- [ ] Each capture exits 0 and the PNG is opened and read. \u2014 judged",
	"",
	"## Steps",
	"",
	"1. `git fetch origin` and `git merge origin/main` on the branch; list the conflicts.",
	"2. Resolve `scripts/tools/fixtures/board-store.ts`: keep this branch's `FIXTURE_CARDS`,",
	"   `LEAD`/`JACK`/`MIKE`/`LILY`/`TOM`/`SAM`, roster and mail; take main's `planOf` by lane,",
	"   `fixturePlanName`, and the temp plan store.",
	"3. Resolve `scripts/tools/fixtures/board.ts`: take main's plan-name changes and keep the",
	"   gavin/jack rename; check the gallery's `card`/`card-*` fixtures still resolve.",
	"4. Resolve `scripts/screenshots.test.ts`, `test/ledger/scripts/screenshots.ts`,",
	"   `frames.json`, `docs/assets/screens/*`, taking this branch's captures where the binaries",
	"   conflict.",
	"5. Recapture on the merge: `capture:screens chrome`, `capture:board`,",
	"   `capture:board --dialog card`, `capture:tool-pngs` (keep only the changed blocks),",
	"   `capture:tools`, `sync:docs`.",
	"6. Run `bun test scripts/fixture-parity.test.ts scripts/board-fixture.test.ts",
	"   scripts/screenshots.test.ts` first, then `bun run check:all`; fix what the merge broke.",
	"7. Commit the merge on the branch and push it.",
	"8. Give gavin the word so the seat lands it: `card land 1352` from the main checkout after",
	"   the worktree is exited with `remove: false keepBranch: true`, then remove the tree by",
	"   re-entering and exiting it.",
	"9. Tag `v0.33.0` on `main`'s HEAD and push the tag with `main` in one push.",
	"10. Create the GitHub release from `report:notes 0.33.0`.",
	"11. Ask for the approval of this dispatch, then run `publish.yml` and watch it; re-run",
	'    `gh release edit v0.33.0 --latest` if GitHub\'s "Latest" mark lands elsewhere.',
	"12. `card advance 1352` to `done`, naming the merge.",
	"",
	"## Files",
	"",
	"- ~ `scripts/tools/fixtures/board-store.ts`",
	"- ~ `scripts/tools/fixtures/board.ts`",
	"- ~ `scripts/screenshots.test.ts`",
	"- ~ `test/ledger/scripts/screenshots.ts`",
	"- ~ `scripts/screens/frames.json`",
	"- ~ `assets/screens/chrome.png`",
	"- ~ `assets/screens/chrome.webp`",
	"- ~ `assets/screens/board.png`",
	"- ~ `assets/screens/team.png`",
	"- ~ `assets/screens/card-dialog.png`",
	"- ~ `assets/screens/tool-renderings.png`",
	"- ~ `assets/tools/*.png`",
	"- ~ `docs/assets/screens/*.png`",
	"- ~ `CHANGELOG.md`",
	"- ~ `package.json`",
].join("\n");

/**
 * The plan as the review reads it: the body, then the ledger the write left.
 *
 * The digests are `signatureMap`'s, the function that signs a plan for approval, so the machine
 * half names this body's own sections rather than hex typed beside it. The revision is the file's.
 */
export const PLAN_CONTENT = `${PLAN_BODY}\n\n${renderLedger({
	schema: 2,
	revision: 1,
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
 * The digests the plan's approval stamped.
 *
 * Equal to the body's own, because the plan was signed as it stands — that equality is the fact
 * the picture shows: a returning reviewer sees a plan nothing has moved since the pen's word.
 */
export const PLAN_BASELINE = sectionDigests(PLAN_BODY);
