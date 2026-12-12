/**
 * The client bundle's own bookkeeping: a helper has one body and one publication.
 *
 * Two fragments that each define `stamp` and each publish it under `board.stamp` make the order in
 * which `client.ts` concatenates them load-bearing — two lines moved and every Team-tab age printed
 * `undefined`. `view/pages.test.ts` holds the bundle's overall shape and is at its named height, so
 * the guard for that hazard has its own suite, with a synthetic bundle that proves it bites rather
 * than only asserting the real one is clean.
 */

import { describe, expect, test } from "bun:test";
import { AGE_WORDS_JS } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { REASON_FOR_JS } from "../card/reason.ts";
import { LABEL_KEY_JS, SAME_WHO_JS } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import { duplicateFunctions, missingBundleBodies } from "../../../../../test/helpers/bundle.ts";
import { BOARD_CLIENT_JS, boardClientJs } from "./client.ts";
import { unfilledPlaceholders } from "../../../../../test/helpers/bundle.ts";

/** A bundle with one name defined twice: two bodies, or one body twice. */
function bundle(secondBody: string | undefined): string {
	return [
		"(function () {",
		"  function stamp(at) { return at; }",
		"  board.stamp = stamp;",
		...(secondBody === undefined ? [] : [`  function stamp${secondBody}`, "  board.stamp = stamp;"]),
		"})();",
	].join("\n");
}

describe("the fragments' bodies", () => {
	test("carries the label comparison the roster row makes, and the key its maps are written under", () => {
		// `board.rosterOf` compares a card's owner against a row through `sameWord`, and both the roster
		// and active fragments key their maps with `labelKey`. A fragment has no import graph, so every
		// body either calls has to reach the string — the failure is a `ReferenceError` on the first
		// paint with every static check green, which is why both halves are asserted here.
		expect(BOARD_CLIENT_JS).toContain("function sameWord(");
		expect(BOARD_CLIENT_JS).toContain(SAME_WHO_JS);
		expect(BOARD_CLIENT_JS).toContain("function labelKey(");
		expect(BOARD_CLIENT_JS).toContain(LABEL_KEY_JS);
	});

	test("carries no fold and no history row, because the column draws neither", () => {
		// The row that stated every label the bus had no record of is gone with the rule that grew it:
		// a fold the fragment cannot find is a `ReferenceError` at the first paint.
		expect(BOARD_CLIENT_JS).not.toContain("board.foldAt.roster");
		expect(BOARD_CLIENT_JS).not.toContain("team-history");
		expect(BOARD_CLIENT_JS).not.toContain("historyLine(");
	});

	test("publishes one word for a state, and no fragment spells one out itself", () => {
		// Two readers — the Agents card's pill and the ask row's owner cell — and one function between
		// them. A fragment that reached for the table and printed `board.stateWord[state]` is how one
		// session read `working 4m` on its card and `free` on the row that names it (#1357).
		expect(BOARD_CLIENT_JS).toContain("board.wordOf = wordOf;");
		expect(BOARD_CLIENT_JS).toContain("wordOf(agent)");
		expect(BOARD_CLIENT_JS).toContain("board.wordOf(");
		expect(BOARD_CLIENT_JS).not.toContain("board.stateWord");
	});

	test("carries the sentence for mail it cannot read, because two fragments print it", () => {
		// The row's chip and the pane's line both print one sentence, spliced into the roster
		// fragment; a page that never received the body throws at the first refused file, which no
		// static check would report.
		expect(BOARD_CLIENT_JS).toContain("function unreadableText(files)");
		expect(BOARD_CLIENT_JS).toContain("unreadableText(agent.refused)");
		expect(BOARD_CLIENT_JS).toContain("unreadableText(refused)");
		expect(BOARD_CLIENT_JS).not.toContain("__UNREADABLE__");
	});

	test("carries the one rule for a current spot-check, and the two bodies it calls", () => {
		// `reasonFor` asks `currentReview` on the page as well as in the transcript, and the page has no
		// import graph: the rule, the lane entry it reads and the staleness it reads arrive as bodies, or
		// the first card face that draws a signed card throws where the whole suite is green.
		expect(BOARD_CLIENT_JS).toContain("function speaks(");
		expect(BOARD_CLIENT_JS).toContain("function promiseEvidence(");
		expect(BOARD_CLIENT_JS).toContain("function promiseDigest(");
	});

	test("renders the frame it was sent, with the rollup's names expanded before anything draws", () => {
		// A frame carries every card once, in its lane, and the rollup groups by id. The expansion is
		// one place, in `paintFrame`, so no fragment reads a name where it expects a card — and a
		// bundle that lost it would draw an empty queue with every static check green. `unassigned` is
		// the one group not expanded: it is the pool's remainder, arithmetic the page does itself.
		expect(BOARD_CLIENT_JS).toContain("board.render(hydrate(view));");
		expect(BOARD_CLIENT_JS).not.toContain("unassigned: expand(round.unassigned)");
		for (const group of [
			"ready",
			"shelved",
			"unplanned",
			"unapproved",
			"unreviewed",
			"untold",
			"blocked",
			"untouched",
			"done",
			"archivable",
		]) {
			expect(BOARD_CLIENT_JS).toContain(`${group}: expand(round.${group})`);
		}
		// The owners are the one group carrying two lists, and both are expanded — asserted one per list,
		// because the id an owner now carries (#925) sits on its own line beside them.
		expect(BOARD_CLIENT_JS).toContain("cards: expand(round.owners[g].cards)");
		expect(BOARD_CLIENT_JS).toContain("done: expand(round.owners[g].done)");
		expect(BOARD_CLIENT_JS).toContain("round.owners[g].id");
	});

	test("carries the one wording an age is printed in, for the card face and the reason rule", () => {
		// `sentence` and `reasonFor` both print "just now" rather than "now ago"; the page has no import
		// graph, so the body crosses as source and is published for the fragment that runs after render's.
		expect(BOARD_CLIENT_JS).toContain("function ageWords(");
		expect(BOARD_CLIENT_JS).toContain(AGE_WORDS_JS);
		expect(BOARD_CLIENT_JS).toContain("board.ageWords = ageWords;");
		expect(missingBundleBodies(BOARD_CLIENT_JS, ["ageWords", "sentence", "reasonFor"])).toEqual([]);
		// The hazard itself: the spliced rule calls a helper only the bundle beside it can carry.
		expect(missingBundleBodies(REASON_FOR_JS, ["ageWords"])).toEqual(["ageWords"]);
	});

	test("fails a spliced body whose helper never reached the string", () => {
		// The hazard the splice above exists for, in four lines: the rule calls a helper, and the
		// bundle that carries the rule would not carry the helper.
		const spliced = `function isHistoryOwner(label, held, roster) { return sameWord(label, label); }`;
		expect(missingBundleBodies(spliced, ["isHistoryOwner", "sameWord"])).toEqual(["sameWord"]);
		expect(missingBundleBodies(`${spliced}\n${SAME_WHO_JS}`, ["sameWord"])).toEqual([]);
		// The key half is the same hazard on a map: `owners[labelKey(group.label)]` with no body for
		// `labelKey` is a page that throws where it draws its Agents column.
		const keyed = `function agentRow(group) { return owners[labelKey(group.label)]; }`;
		expect(missingBundleBodies(keyed, ["agentRow", "labelKey"])).toEqual(["labelKey"]);
		expect(missingBundleBodies(`${keyed}\n${LABEL_KEY_JS}`, ["labelKey"])).toEqual([]);
	});
});

describe("the bundle's definitions", () => {
	test("has no name carrying two bodies", () => {
		expect(duplicateFunctions(BOARD_CLIENT_JS)).toEqual([]);
	});

	test("fails a name two fragments define, because the concatenation order picks the winner", () => {
		// The hazard, in six lines: which function a caller reaches is the order `client.ts` joins
		// the fragments, and the loser's callers silently answer from the other body.
		expect(duplicateFunctions(bundle("(at, wording) { return wording; }"))).toEqual(["stamp"]);
		expect(duplicateFunctions(bundle(undefined))).toEqual([]);
	});

	test("passes one body carried twice, which is one builder emitted per instance", () => {
		// `keysDialogScript` is `dialogScript` called a second time, so a page with two dialogs
		// carries two copies of one body. Two identical bodies cannot disagree about which answers
		// a caller, and the alternative — naming the allowance — would pin the dialog kit's shape.
		expect(duplicateFunctions(bundle("(at) { return at; }"))).toEqual([]);
	});
});
describe("the clocks the page runs on", () => {
	test("ships its own two periods, and lets a fixture shorten them without a placeholder surviving", () => {
		// The splice has three ways to lie: the shipped page loses its numbers, a fixture's pair never
		// reaches the template, or a `__NAME__` is left for the browser to read as a variable.
		expect(BOARD_CLIENT_JS).toContain("var CHANGE_MS = 1500;");
		expect(BOARD_CLIENT_JS).toContain("}, 1000);");
		const short = boardClientJs({ changeMs: 500, ageTickMs: 100 });
		expect(short).toContain("var CHANGE_MS = 500;");
		expect(short).toContain("}, 100);");
		expect(unfilledPlaceholders(BOARD_CLIENT_JS)).toEqual([]);
		expect(unfilledPlaceholders(short)).toEqual([]);
	});
});
