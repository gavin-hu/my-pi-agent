/**
 * The browser suites, declared once.
 *
 * A suite that drives Chrome costs roughly two hundred milliseconds a case — a document, a click,
 * a read — where a suite that reads the same page as a string costs two milliseconds for all of
 * them. Forty-one files therefore decide what `bun run check` feels like, and the one hand-kept list
 * of seven of them (in `test/wait-budget.test.ts`) meant the other thirty-four were counted by
 * nobody: the hook rule said "every browser suite" and covered a sixth of the layer.
 *
 * A value module rather than a contract, because two contracts read it — the hook rule in
 * `test/wait-budget.test.ts`, and the declaration check in `test/gates/rules/browser-budget.ts`, which
 * proves the list matches the tree in both directions. A `*.test.ts` cannot hold it: a test file
 * imported by another test file runs its cases twice, and `test/gates/rules/layout.ts` allows `test/` to
 * hold only helpers and package-level contracts.
 *
 * There is no second list of "the suites a local gate keeps". There was — four smoke suites and an
 * ignore flag per remaining path — and it bought a fast local gate by letting the layer go red
 * unseen, which is a trade a gate cannot make. The runner now runs whatever the change reaches, so
 * an addition to this list costs time and never coverage, and this file is one list rather than two
 * that can disagree.
 */

/** Every suite that boots a browser, repo-relative. The hook rule and the declaration read this. */
export const BROWSER_SUITES: readonly string[] = [
	"packages/pi-bytefly-team/extensions/team/view/agent-age.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/card-ring.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/behaviour.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/chrome.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/dialog-behaviour.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/desk-pane.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/desk-place.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/desk-query.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/face.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/fields-behaviour.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/filter-behaviour.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/foot.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/header-behaviour.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/hold.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/kind.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/lane-heads.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/machines.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/named-owners.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/owner-join.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/path-holds.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/plan-row-behaviour.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/presented-ask.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/queue.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/queue-row-facts.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/repaint.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/run-row-behaviour.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/tabs.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/team-mail.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/team-roster.test.ts",
	"packages/pi-bytefly-team/extensions/team/view/team.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/opening.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/view/review/chrome.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/view/review/drafts.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/view/review/face.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/view/review/file-chrome.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/view/review/file-place.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/view/review/interaction.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/view/review/live.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/view/review/place.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/view/review/rail-row.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/view/review/threads.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/view/review/writes.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/view/browse/breakpoints.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/view/browse/head-menu.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/view/browse/palette.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/view/browse/panel-geometry.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/view/browse/reveal.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/view/browse/subject-behaviour.test.ts",
	"packages/pi-bytefly-code/extensions/codebase/view/browse/tree-marks.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-band.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-behaviour.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-blocks.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-controls.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-focus.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-diff.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-drafts.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-comments.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-column.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-note-kind.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-note-outcome.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-where.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-note-record.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-files.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-jump.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-live.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-narrow.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-outline-live.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-rail.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-shortcuts.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-switch.test.ts",
	"packages/pi-bytefly/extensions/plan/web/web-view.test.ts",
];
