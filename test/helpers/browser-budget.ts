/**
 * What each browser suite may cost, in seconds, and the layer's total.
 *
 * `bun run bench:browser` times each file and holds it to its ceiling. The numbers are a measured
 * value plus half again: wall clock is not deterministic the way a line count is, and a file that
 * merely ran on a loaded machine must not redden a landing. That makes them a ratchet rather than
 * a stopwatch — a file over its ceiling is a case that got slower or an interaction that started
 * waiting, and naming it here is the deliberate act the gate asks for. A ceiling may only fall,
 * and the total is held separately so forty small regressions cannot hide behind forty green files.
 *
 * Seeded by #899 from its own readings, each file run alone with its own launch: the layer fell
 * from 108.65 s to 57 s there, and these are those per-file numbers at 1.5x.
 *
 * #1229 measured the seven files that joined `BROWSER_SUITES` without a ceiling — one launch each,
 * on this machine: `agent-age` 2.51 s, `file-chrome` 1.36, `named-owners` 1.33, `place` 1.27,
 * `owner-join` 1.15, `presented-ask` 1.13, `web-field-note` 1.09 — and every entry below is that
 * reading at its own 1.5x. The same run found two ceilings the layer had outgrown, and raised them
 * the same way, which is a reviewed decision rather than a quiet one: `code-review/view/chrome`
 * 2.0 → 3.5 (2.31 s and 2.35 s on two runs) and `board/view/filter-behaviour` 1.4 → 3.4 (2.23 s and
 * 2.29 s; #1216 added nine cases to it). `code-review/view/drafts` went 3.2 → 5.1 on the same
 * arithmetic (3.43 s), and the total was raised from 100 to 120 because three runs straddled it —
 * 93.47 s, 103.99 s and 101.24 s — with a different file over its own ceiling each time, which is a
 * loaded machine rather than one suite getting slower: the ceilings are read as the layer's cost on
 * a quiet one, and a further raise is a card, not an edit here.
 *
 * #1520 added two cases to `plan/web/web-live` — a frame over an open composer, and a note carried
 * onto a reworded block — and the file read 2.26 s on a loaded box, so the ceiling is that at about
 * half again, the same arithmetic as every entry above.
 *
 * #1529 added `code-review/view/file-place`, five cases over two page loads and a reload each: the
 * file ran 1.41 s and 1.48 s alone on this machine, so the ceiling is 2.2 — the larger reading at
 * half again, and no raise to the total, which the five cases do not straddle.
 */

/** Each file's ceiling in seconds. A file with no entry fails the bench. */
export const BROWSER_FILE_BUDGET_S: Readonly<Record<string, number>> = {
	"extensions/team/view/agent-age.test.ts": 3.8,
	"extensions/team/view/behaviour.test.ts": 7.5,
	"extensions/team/view/chrome.test.ts": 1.7,
	// #1714: three cases over one bus — a message landed under a scrolled list, the heads measured, and the
	// cards' refs. 2.18 s alone on this machine, so the ceiling is that at 1.5x.
	"extensions/team/view/desk-place.test.ts": 3.3,
	"extensions/team/view/dialog-behaviour.test.ts": 3.4,
	"extensions/team/view/face.test.ts": 1.7,
	"extensions/team/view/fields-behaviour.test.ts": 1.7,
	"extensions/team/view/filter-behaviour.test.ts": 3.4,
	"extensions/team/view/header-behaviour.test.ts": 1.8,
	// #1651: six cases over one tab — the frame count case and the rail case that waits a note count rather
	// than a wall clock. 5.75 s alone on this machine, so the ceiling is that at 1.5x.
	"extensions/team/view/hold.test.ts": 8.6,
	"extensions/team/view/kind.test.ts": 1.8,
	"extensions/team/view/lane-heads.test.ts": 1.5,
	"extensions/team/view/machines.test.ts": 1.5,
	"extensions/team/view/named-owners.test.ts": 2.0,
	"extensions/team/view/owner-join.test.ts": 1.7,
	"extensions/team/view/plan-row-behaviour.test.ts": 1.9,
	"extensions/team/view/presented-ask.test.ts": 1.7,
	"extensions/team/view/queue.test.ts": 4.1,
	"extensions/team/view/queue-row-facts.test.ts": 2.1,
	"extensions/team/view/repaint.test.ts": 12.9,
	"extensions/team/view/run-row-behaviour.test.ts": 1.7,
	// #1655: six cases over one tab opening four documents — three addresses and a click — plus the two
	// width cases. 1.89 s alone on this machine, so the ceiling is that at 1.5x.
	"extensions/team/view/tabs.test.ts": 2.9,
	"extensions/team/view/team-mail.test.ts": 1.6,
	"extensions/team/view/team.test.ts": 2.5,
	"extensions/codebase/view/review/chrome.test.ts": 3.5,
	"extensions/codebase/view/review/drafts.test.ts": 5.1,
	"extensions/codebase/view/review/face.test.ts": 1.5,
	"extensions/codebase/view/review/file-chrome.test.ts": 2.0,
	"extensions/codebase/view/review/file-place.test.ts": 2.2,
	"extensions/codebase/view/review/interaction.test.ts": 6.3,
	"extensions/codebase/view/review/live.test.ts": 1.9,
	"extensions/codebase/view/review/place.test.ts": 1.9,
	"extensions/codebase/view/review/rail-row.test.ts": 1.8,
	"extensions/codebase/view/review/threads.test.ts": 3.4,
	"extensions/codebase/view/review/writes.test.ts": 3.9,
	"extensions/codebase/view/browse/breakpoints.test.ts": 10.5,
	"extensions/codebase/view/browse/head-menu.test.ts": 2.9,
	"extensions/codebase/view/browse/palette.test.ts": 3.0,
	"extensions/codebase/view/browse/subject-behaviour.test.ts": 2.1,
	"extensions/plan/web/web-band.test.ts": 2.9,
	"extensions/plan/web/web-behaviour.test.ts": 6.5,
	"extensions/plan/web/web-blocks.test.ts": 1.7,
	"extensions/plan/web/web-controls.test.ts": 2.4,
	"extensions/plan/web/web-focus.test.ts": 3.5,
	"extensions/plan/web/web-drafts.test.ts": 3.3,
	"extensions/plan/web/web-field-note.test.ts": 1.6,
	"extensions/plan/web/web-jump.test.ts": 2.0,
	"extensions/plan/web/web-live.test.ts": 3.4,
	"extensions/plan/web/web-narrow.test.ts": 3.8,
	"extensions/plan/web/web-outline-live.test.ts": 14.2,
	"extensions/plan/web/web-rail.test.ts": 1.9,
	"extensions/plan/web/web-shortcuts.test.ts": 3.8,
	"extensions/plan/web/web-switch.test.ts": 2.7,
	"extensions/plan/web/web-view.test.ts": 1.6,
};

/**
 * The layer's ceiling: the sum a run of every file may spend, measured the same way.
 *
 * 86.15 s was the second run — forty files, each alone, after the tab and pool work landed — so
 * this is that reading and about a sixth again, not the 112 s the seed first named. #1229 raised it
 * from 100: with 47 files, three runs read 93.47 s, 103.99 s and 101.24 s, and the worst of them at
 * about a sixth again is 120.
 */
export const BROWSER_TOTAL_BUDGET_S = 120;
