/**
 * The browser suites, declared once.
 *
 * A suite that drives Chrome costs roughly two hundred milliseconds a case — a document, a click,
 * a read — where a suite that reads the same page as a string costs two milliseconds for all of
 * them. Forty-one files therefore decide what `bun run check` feels like, and the one hand-kept list
 * of seven of them (in `test/wait-budget.test.ts`) meant the other thirty-four were counted by
 * nobody: the hook rule said "every browser suite" and covered a sixth of the layer. The team
 * page's browser suites (#1836) and the plan review page's 22 browser suites (#1837) moved to the
 * isolated `web-e2e` package behind `bun run verify:e2e`, leaving 19 files here.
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
];
