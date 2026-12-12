/**
 * A tool drawn through bytefly's frame, for the two root contracts that read it.
 *
 * `tool-render.test.ts` proves the shape every row shares and `tool-rows.test.ts` holds the
 * height a collapsed block is allowed, so both draw the same call and the same result through
 * the same frame. The extension list, the render context, the height table, and the width set
 * are the things a second copy drifts on first, so they live here: `shared-helpers.test.ts`
 * fails a body two suites carry, and this is the answer to it rather than a way around it.
 *
 * Registration only — no session hook runs here, so no store, state, or network is touched.
 * Nothing in this module holds module-level state; every function builds what it returns.
 */

import { expect } from "bun:test";
import { createEditToolDefinition } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { registerRound as board } from "@gavin-hu/pi-bytefly-team/extensions/team/round.ts";
import bytefly from "@gavin-hu/pi-bytefly/extensions/bytefly/index.ts";
import codebase from "@gavin-hu/pi-bytefly-code/extensions/codebase/index.ts";
import fileOpen from "@gavin-hu/pi-bytefly/extensions/file-open/index.ts";
import fileRead from "@gavin-hu/pi-bytefly/extensions/file-read/index.ts";
import goal from "@gavin-hu/pi-bytefly/extensions/goal/index.ts";
import jobs from "@gavin-hu/pi-bytefly/extensions/job/index.ts";
import memory from "@gavin-hu/pi-bytefly/extensions/memory/index.ts";
import planMode from "@gavin-hu/pi-bytefly/extensions/plan/index.ts";
import question from "@gavin-hu/pi-bytefly/extensions/question/index.ts";
import { registerMail as sessionBus } from "@gavin-hu/pi-bytefly-team/extensions/team/mail/register.ts";
import subagent from "@gavin-hu/pi-bytefly/extensions/subagent/index.ts";
import todo from "@gavin-hu/pi-bytefly/extensions/todo/index.ts";
import webAccess from "@gavin-hu/pi-bytefly/extensions/web-access/index.ts";
import wechat from "@gavin-hu/pi-bytefly-wechat/extensions/wechat/index.ts";
import { registerTools as registerWorktreeTools } from "@gavin-hu/pi-bytefly/extensions/git/worktree/tools.ts";
import { createFakePi } from "./fakes.ts";

/** Every extension that registers a tool with a renderer, as the gallery does. */
export const EXTENSIONS: Array<(pi: any) => void> = [
	bytefly,
	fileRead,
	fileOpen,
	codebase,
	goal,
	jobs,
	memory,
	planMode,
	question,
	sessionBus,
	subagent,
	todo,
	webAccess,
	wechat,
	board,
	// The tool's renderers only: the extension's root-tool wrappers shadow `edit`/`write`/`bash`
	// for an isolated session, and these suites draw tool blocks rather than a session.
	(pi: any) => registerWorktreeTools(pi),
];

/** The synthetic cwd every fixture is drawn at. */
export const FIXTURE_CWD = "/home/u/repo/project";

/** The built-ins whose block this package draws, so the ledger measures them too. */
export const OWNED_BUILTINS = new Set(["edit"]);

/**
 * The base renderer a fixture draws through: the extension's tool, or the host's
 * own definition for a built-in whose body the package draws (`edit`).
 */
export function baseRendererFor(name: string, tools: Map<string, any>): any {
	return tools.get(name) ?? (OWNED_BUILTINS.has(name) ? createEditToolDefinition(FIXTURE_CWD) : undefined);
}

/** The widths the transcript is exercised at: wide, split, and narrow. */
export const WIDTHS = [80, 48, 40];

/** The viewport the height budget is measured at: Pi's transcript width on a settled terminal. */
export const BUDGET_WIDTH = 80;

/** Control characters that must never reach the terminal; SGR may. */
const RAW_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;

/** A render context with the fields the package renderers read. */
export function toolBlockContext(overrides: Record<string, unknown> = {}): any {
	return {
		args: {},
		toolCallId: "call-contract",
		invalidate: () => {},
		lastComponent: undefined,
		state: {},
		cwd: "/home/u/repo/project",
		executionStarted: true,
		argsComplete: true,
		isPartial: false,
		expanded: false,
		showImages: false,
		isError: false,
		durationMs: undefined,
		outputPad: 0,
		...overrides,
	};
}

/** The frame and the tools, registered once for the cases that draw through the frame. */
export function blockHarness(): { frame: any; tools: Map<string, any> } {
	const fake = createFakePi();
	for (const extension of EXTENSIONS) extension(fake.pi);
	const frame: any = fake.toolRenderers[0];
	expect(frame, "bytefly registered no tool frame").toBeDefined();
	return { frame, tools: fake.tools };
}

/** Every tool the package's extensions register. */
export function registeredTools(): Map<string, any> {
	const fake = createFakePi();
	for (const extension of EXTENSIONS) extension(fake.pi);
	return fake.tools;
}

/** Assert every line fits the width and carries no raw control characters. */
export function expectBlockBounded(lines: string[], width: number, label: string): void {
	for (const line of lines) {
		expect(visibleWidth(line), `${label} exceeds ${width}`).toBeLessThanOrEqual(width);
		expect(stripTerminalSequences(line), `${label} carries a control character`).not.toMatch(RAW_CONTROL);
	}
}

/**
 * The height each package fixture's collapsed block is allowed, in rows, at 80 columns.
 *
 * A number here is a ceiling, and the table is a ratchet: each one is what the block
 * drew when the budget landed, a trim lowers it, and an entry may only fall. Raising
 * one is a deliberate edit that states its reason beside the number — never an
 * adjustment to get green, which is how a transcript grows a row per release in
 * silence. `LONG_SUITES` in `suite-sizes.test.ts` holds the same shape for a suite's
 * lines, and `LONG_MODULES` for a module's.
 *
 * Package fixtures, plus the one built-in whose body this package draws (`edit`, see
 * `OWNED_BUILTINS`): a ceiling over Pi's own renderers would pin the host's release
 * cadence, which is why no other built-in is named. The eight expanded fixtures are the
 * gallery's `ctrl+o` variants rather than the block a session shows.
 *
 * No package fixture reaches the transcript through bytefly's generic fallback any more:
 * `worktree` and `open_path` got renderers of their own (#742, #1341) and `code_review`'s pair
 * was the last of them (#1342). The frame still resolves each fixture's tool by name rather than
 * reading `fake.tools` alone, because the tool a fixture is drawn with is not always the name it
 * is filed under.
 */
export const COLLAPSED_ROWS: Record<string, number> = {
	board: 2,
	"board-archived": 2,
	// 4 -> 2: a refusal draws its verdict and folds the route behind the expand hint; the
	// instruction is still in the result, which is where the model reads it.
	"board-gated": 2,
	// The one read: the card line and the actor, the shape every write's line has too.
	card: 2,
	"card-take": 2,
	"card-refused": 2,
	"card-contract": 2,
	"card-present": 2,
	"card-hand": 2,
	// 3 for the tally: a rounded read's line carries the asks it used to hide behind an owner count,
	// and a board with four of them folds to two lines at 80. The block is still the line — the
	// second row is the reason a lead reads it at all.
	"board-round-line": 3,
	// 2 -> 1 for an active goal: the call line names the objective and the widget above the
	// editor carries the status. A finished or re-planned goal still draws its word, because the
	// widget may be set to hide an achieved one and scrollback is then the only record.
	goal: 1,
	job: 3,
	// 3 -> 2: the confirmation line stays, the `Now 2 project, 1 global.` stat goes -- the next
	// `list` is where a count is read.
	memory: 2,
	"memory-long-subject": 2,
	// The same rule as `memory`, held to a write that changed a note rather than added one: the
	// verdict and the handle, never the counts. Before this entry the block drew 3 rows and no
	// test could say so.
	"memory-update": 2,
	open_path: 2,
	// The reveal variant's row is its mode word and no path: the argument was already absolute, so
	// the call line carried it and the body owes only what the label `Open` cannot say.
	"open_path-revealed": 2,
	// One row for the whole block: an absolute argument under `open` is answered by its own call
	// line, so the body draws nothing at all.
	"open_path-absolute": 1,
	// 2 -> 1: entering plan mode is the session status line's fact, and the call line already
	// names the verb. The refusals that state something new ("No UI to confirm") still draw.
	plan: 1,
	"plan-cancel": 2,
	// 13 -> 3: the review screen has just drawn the plan, so the block states the count and the
	// path, and the body is one expand away -- the heading carries that affordance.
	"plan-exit": 3,
	"plan-write": 2,
	// 5 -> 3: the option list moved behind the expand hint, where the dialog's own copy already
	// lives, and an answer now names the label instead of its position in that list. One row per
	// answered question is what is left, and `ctrl+o` draws the options it used to repeat.
	question: 3,
	// 3 -> 2: the same trim, on a block that only ever drew its call line and one word.
	"question-cancelled": 2,
	// The address a person opens, one row: the call line already names the action and the
	// comparison, so the body owes only what no call can know.
	"code_review-open": 2,
	// A section, not a verdict: the comments are the result, so the body is one row per comment,
	// capped at three with the rest behind the expand key. A count above them would be the row
	// that restates the rows below it.
	"code_review-comments": 3,
	read_doc: 2,
	// The one built-in the package draws (`block/diff.ts`): two hunks, a header each, a
	// break mark and a counted fold — 12 rows at 80 is the grid's whole budget, and it may
	// only fall. The other built-ins stay out, because a ceiling over Pi's own renderers
	// would pin the host's release cadence rather than this package's.
	edit: 12,
	"read_doc-running": 2,
	send_wechat: 2,
	"send_wechat-file": 2,
	"send_wechat-running": 2,
	session: 2,
	// The tool cannot join: the bus's member half is not handed to it, so the gallery draws the
	// refusal a model reads instead of the transcript line a join used to have.
	"session-join-refused": 2,
	// 13 -> 10 -> 8. The blank rows went first (three of them), then the duplicate: the call line named
	// every task and the result named it again with the verdict appended at the far right. The result
	// owns the row now, the verdict leads it, and a task that produced nothing draws no body row.
	// 6 -> 7 for #1695: the two retired shapes are one graph, so this is two steps — a rollup, two
	// rows and the failure's line — and the call line above them is the graph's label and edge.
	subagent: 7,
	// The step cap at twelve: the fixture the ledger was missing, because a ceiling measured on two
	// steps is a hope. 26 is what the eight-task batch drew before the first trim — the duplicate
	// identity and a body row per item — then 13 from the cap and the one-row-per-task grammar.
	// 8 -> 17 for #1695: what `tasks` was capped at (eight) is now a graph's twelve steps, and a step
	// block draws every step it declares, so the cap is the number this row holds (#1695).
	"subagent-many": 17,
	// A workflow's rows are steps, not runs: this is a five-step graph with one fan-out, so the
	// ceiling buys the rollup, one row per step, the fan-out's own row and the shared footer. Its
	// size is the graph a call declares, which is why this row is here rather than a run tally (#1662).
	"subagent-plan": 10,
	// 5 -> 2: the widget above the editor carries the list, so the block states only where the
	// work stands. The rail is what expanding draws.
	todo: 2,
	watch: 3,
	web_fetch: 2,
	"web_fetch-rejected": 2,
	web_search: 7,
	// Nine rows across the four actions became seven when the tool grew a renderer (#742): the
	// block draws the facts it read instead of the sentence written for the model. `prune` is the
	// one entry that went up, 2 -> 3: the fallback's single sentence named no path, and a prune
	// that cannot say which worktrees went is the block a person has to expand to read.
	worktree: 2,
	"worktree-exit": 2,
	"worktree-list": 4,
	"worktree-prune": 3,
};
