/**
 * Always-on prompt budget: the per-turn injected context, and every tool surface a request pays for.
 *
 * The injected-context builders are pure, so a regression in the text re-injected every turn fails
 * fast. A tool's surface is its description, its line in the tools list, its guidelines, and its
 * parameter schema as JSON — summed the way a request pays for them — and the ceilings live in one
 * table, `CEILINGS`, one row per always-on multi-verb tool.
 *
 * Every number is measured on the **registered** surface (`helpers/registered.ts`), never on an
 * exported constant's copy: a ceiling read from an export would pass while the text the model
 * receives had grown, and the copy is the half that drifts. That is the same loader
 * `tool-caps.test.ts` uses for the schema keywords, so one definition answers both questions.
 * `test/dependencies.test.ts` holds the registration graph; this holds the text.
 */

import { describe, expect, test } from "bun:test";
import {
	buildBoardContext,
	MAX_CONTEXT_CARDS,
	MAX_CONTEXT_CHARS,
} from "@gavin-hu/pi-bytefly-team/extensions/team/board-context.ts";
import {
	buildLeadContext,
	LEAD_CONTEXT_MARKER,
	MAX_LEAD_CHARS,
	MAX_LEAD_LINES,
} from "@gavin-hu/pi-bytefly-team/extensions/team/lead-context.ts";
import { buildGoalContext, GOAL_CONTEXT_MARKER } from "@gavin-hu/pi-bytefly/extensions/goal/index.ts";
import { PLAN_MODE_MARKER, planModeContext } from "@gavin-hu/pi-bytefly/extensions/plan/index.ts";
import { WECHAT_CHANNEL_PROMPT } from "@gavin-hu/pi-bytefly-wechat/extensions/wechat/text/channel.ts";
import { formatWorktreeSection } from "@gavin-hu/pi-bytefly/extensions/git/worktree/index.ts";
import type { WorktreeState } from "@gavin-hu/pi-bytefly/extensions/git/worktree/state.ts";
import { CARD_VERBS, RETIRED_CARD_ACTIONS } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";
import { JOIN_LABEL } from "../packages/pi-bytefly-team/extensions/team/round/round.ts";
import { numberedCard } from "./helpers/fixtures/board-cards.ts";
import { type RegisteredTool, registeredTools } from "./helpers/registered.ts";

const WORKTREE: WorktreeState = {
	active: true,
	path: "/main/.pi/worktrees/feat",
	branch: "worktree-feat",
	repoRoot: "/main",
	baseRef: "HEAD",
	baseRefMode: "head",
	createdByUs: true,
};

describe("injected prompt budget", () => {
	test("plan mode context stays within its ceiling", () => {
		// 960 -> 1,470 when the plan's shape moved out of the tool description and into the
		// context injected while planning; 1,360 for #1466, which spends the shape on the rule
		// table's own lines and gives up the two sentences that restated the tool's guidelines or
		// the policy's own refusals. 1,422 because the eight headings are the team brief's own
		// words now and a longer heading is a longer prompt line: the rows are one line each and
		// the growth is theirs, not prose. 1,629 for the two rows the brief has and this contract did
		// not — the optional rules row and the contracts row — which is one taught line each, and the
		// section names are the brief's own words rather than words chosen to fit a ceiling.
		const context = planModeContext();
		expect(context.length).toBeLessThanOrEqual(1_629);
		expect(context).toContain(PLAN_MODE_MARKER);
	});

	test("an active goal adds one bullet and stays within the ceiling", () => {
		const context = planModeContext({ objective: "x".repeat(2000), status: "active" });
		expect(context).toContain("- Current session goal: ");
		expect(context.split("\n").length).toBe(planModeContext().split("\n").length + 1);
		// The objective is clipped, with an ellipsis, so a long goal cannot break the
		// ceiling; `goal` still injects the full objective every turn.
		expect(context).toContain("…");
		// The ceiling already leaves room for this bullet: the goal is clipped to 64 characters,
		// so one active goal costs the same lines whatever it says.
		expect(context.length).toBeLessThanOrEqual(1_629);
	});

	test("a finished goal is not restated", () => {
		expect(planModeContext({ objective: "finished it", status: "done" })).toBe(planModeContext());
	});

	test("goal context is the marker plus the objective, with no fixed prose", () => {
		expect(buildGoalContext({ objective: "ship it", status: "active" })).toBe(`${GOAL_CONTEXT_MARKER}\nship it`);
	});

	test("worktree section stays within its ceiling and keeps the facts", () => {
		const section = formatWorktreeSection(WORKTREE);
		expect(section.length).toBeLessThanOrEqual(260);
		expect(section).toContain(WORKTREE.path);
		expect(section).toContain("worktree` action `exit");
	});

	test("an inherited worktree says not to exit it", () => {
		expect(formatWorktreeSection({ ...WORKTREE, borrowed: true })).toContain("inherited");
	});

	test("the wechat channel contract stays within its ceiling and names the medium", () => {
		// Always on for every peer request: keep it small, and keep the rules a
		// terminal-shaped answer gets wrong (the phone, and commands).
		expect(WECHAT_CHANNEL_PROMPT.length).toBeLessThanOrEqual(700);
		expect(WECHAT_CHANNEL_PROMPT.split("\n").length).toBeLessThanOrEqual(12);
		expect(WECHAT_CHANNEL_PROMPT).toContain("on a phone");
		expect(WECHAT_CHANNEL_PROMPT).toContain("run a command");
		expect(WECHAT_CHANNEL_PROMPT).toContain("recommendation");
		expect(WECHAT_CHANNEL_PROMPT).toContain("attachment");
	});
});

/**
 * The always-on text of one tool, summed the way a request pays for it: its description, the
 * line in the tools list, its guidelines, and its parameter schema as JSON.
 *
 * Read from the *registered* definition (`helpers/registered.ts`), never from a constant's
 * copy. That is the rule the table below rests on: a ceiling measured on an export would pass
 * while the text the model receives had grown, and the copy is the half that drifts — so the
 * loader is shared with `tool-caps.test.ts`, which reads the same definitions' schema keywords.
 */
function surface(tool: RegisteredTool): number {
	return (
		tool.description.length +
		tool.promptSnippet.length +
		tool.promptGuidelines.join("\n").length +
		JSON.stringify(tool.parameters ?? {}).length
	);
}

/** The registered definition of one tool, or a failure naming which is missing. */
async function toolNamed(name: string): Promise<RegisteredTool> {
	const tool = (await registeredTools()).find((candidate) => candidate.name === name);
	if (tool === undefined) throw new Error(`no registered tool "${name}"`);
	return tool;
}

/** One surface's ceiling: the characters, the guidelines' joined length, and the longest bullet. */
interface Ceiling {
	tool: string;
	/** Most characters the registered surface may cost, measured. It may only fall. */
	max: number;
	/** Most characters the guidelines may join to, measured. It may only fall. */
	guidelines: number;
	/**
	 * The longest single bullet the surface had when it was first measured; a bullet may not grow
	 * past it. Per row rather than one number for the package: the 170 this file used to hold was
	 * what `board`'s three cost, and two surfaces that joined the table already had a 177 and a
	 * 178-character bullet, so a package-wide bound here would be a new rule, not a measurement.
	 */
	longest: number;
}

/**
 * The ceilings of every always-on multi-verb tool, measured rather than quoted.
 *
 * One table, one home: a tool with verbs pays for its whole surface on every request, so its
 * ceiling lives here, beside the three that had one before this table existed. The two
 * mode-shaped tools with no `action` parameter (`subagent`'s three modes, `send_wechat`'s one
 * of three fields) are rows too — they are just as redraw-heavy a call surface — and the case
 * below fails a registered tool that has an `action` and no row here, so a new verb-shaped tool
 * cannot arrive with nobody having measured it. A single-verb tool (`goal`, `read_doc`, `open_path`,
 * `web_search`) is out of scope: it has no verb list to choose wrong. Out of scope is not
 * the same as unmeasured, so two carry a row anyway: `web_fetch`, whose surface publishes a configured
 * body cap the model must know before it calls (#898), and `todo`, which cost more than two measured
 * rows while stating three of its own facts twice (#959).
 */
const CEILINGS: readonly Ceiling[] = [
	// This surface's long fall is #821 through #1049 (8,156 to 6,066): every union became a string
	// enum, the caps moved from prose into the schema, `approve` and `review` merged into one `present`,
	// and each verb gave up the sentences its own fields state. The history stays in git; what a reader
	// needs here is the number and the fact that it may only fall.
	// 3,136 → 2,588 for #1418: `action` stopped printing the verb list twice, paid by three field
	// sentences; guidelines 262 → 228, longest 102 → 91.
	// `board` and `session` became `card` and `team` (#1607): the collection's verbs and fields sit in
	// `card` (8,679 → 8,584) and the round's membership verbs in `team`; the 95 given back was three
	// restatements the merge deleted — a second and third description intro, `action` doc, and the
	// closed-round sentence printed twice.
	// `team` then took `state` from `board`'s deleted row (+85), which is why its own row rose while
	// the pair's total fell: what is left is a verb paid for and no copy of it.
	// The plan also gave `team` `seat` and `round` (#1133): the card's acceptance records both refused.
	// A new row, and the whole of what a card costs: eighteen verbs, a collection that names no id and a
	// card that must, and the workflow order no single verb doc can state. 4,902 → 4,896 when `hand` gained the clause that says why it
	// needs a team where `take` does not: the cost was paid by `release`, whose doc restated the `from`
	// field's own sentence about a stopped owner and the lead.
	// 4,896 → 4,862 for `decide`: the verb, its `why`, and the `move` doc's "still stored" tail — paid by
	// `hand`, `present`, `shelve` and `from`, each restating the field or the refusal that already says it.
	// 4,591 is the measurement after the waiver (#1275): `sign` says the `override` word, and `present`
	// gives up the sentence the verb beside it now owns.
	// 4,591 → 4,549 for `resign` (#1258), paid by `show` giving up its restatement of the description's
	// own field list, and by `advance`, `take`, `park`, `sign` and `hand` each saying their field again.
	// 4,591 → 4,521 for #1411: the prompt named `move` three times and `shelve` twice, verbs no schema
	// accepts, so the five strings are repaired — and `note` gave up the clause a verb that never read it
	// owned, which paid for the rest. The guidelines fell with them: 316 → 297, the longest bullet 127 → 125.
	// 4,521 → 4,510 for #1418; 4,510 → 4,508 for #1426: fields say when a verb refuses them.
	// 5,945 for the `reason` field the park publishes: the escalation code vocabulary in the schema.
	// 5,945 → 5,928 for #1776: `paths` gains "`[]` clears`, paid by guideline 3's tail (322 → 246, 106 → 104).
	// 5,928 → 5,924 for #1841: the route and conditional round rule rewritten, paid by trimmed verb docs.
	{ tool: "card", max: 5_924, guidelines: 239, longest: 97 },
	// 2,095 was the reader alone: ten verbs, one path field, and a description that listed them by hand.
	// The write half measures 3,229, and the raise is what it buys: six verbs with the doc sentence each
	// one publishes, four bounded fields, and a description generated from the table instead of written
	// beside it — so every word of the growth is a fact the model reads nowhere else, and deleting one
	// here would delete a field's own sentence. Guidelines 194 (three bullets), longest 71.
	// 3,229 → 3,204 for #1841: the round clause left the third guideline, so guidelines fell to 169.
	{ tool: "git", max: 3_204, guidelines: 169, longest: 65 },
	// 3,111 before the verb list stopped being written twice; 2,349 after `claim`/`reclaim` left;
	// 2,335 when `action` became a string enum and the bus's bounds moved into the schema.
	// 2,135 before the parameters stopped restating the description; 2,159 after #748's bounds;
	// 2,154 after #821 — the `action` doc took the fact that separates the two readers (`inbox`
	// consumes, `read` keeps), and the description's `(consume/show)` copy is what paid for it.
	// 2,154 → 2,274 after #835: `release` took `holder`, ~120 net once `key` gave up its restatement
	// and `about` its `maxLength` tail — the field costs that and buys a peer's claims moving to the
	// seat, so a stalled wave is re-dispatchable without a restart. A ceiling that rises without the
	// second half is drift with a green test.
	// 2,274 → 1,929 after #1051: the `join` action left the tool — its verb, its three fields, and the
	// guideline that told a model to give a peer `join` — because the member half is no longer handed
	// to this surface. The description pays ten characters back to name the door it lost, and the
	// ceiling falls with the surface rather than staying where the action used to be.
	// 1,929 → 1,688 after #1055: `claim` and `release` left the tool with their field table row,
	// the `holder` parameter, the guideline that told a model to lock a file, and the two sentences
	// of description — the surface falls with the verbs, which is the only direction it may move.
	// 1,688 to 1,687 at the one-tool-per-noun landing: `inbox` left the verb list and the `ask` kind
	// arrived, and the description, the `action` doc and the second bullet were rewritten to pay for
	// the exchange, so the surface fell by a character rather than keeping the old number.
	// 2,811 for the `reason` field the person-addressed send publishes: its vocabulary and condition.
	// 2,811 → 2,799 for #1841: the description names the off-team membership doors and `to` names the roles.
	{ tool: "team", max: 2_799, guidelines: 184, longest: 55 },
	// 5,575 -> 5,132 when the promise became four schema fields and the 39-line example left the
	// description for the context injected while planning: the shape is read where it is written.
	// 5,132 -> 3,576 at #1303: `exit` became the ask and the sign, so the paragraph describing its
	// review screen and the two sentences the guidelines already state left the description. The
	// bullets paid their own 624 -> 604 by dropping `cancel`'s restatement of the action enum.
	// 3,384 -> 3,398 when plan's record stopped knowing the board's verbs (#1441): the meta sentence and
	// the board clause's refusal went with the judges; two decoy fields say "refused" instead of reading
	// as inputs; and the description gained the one authoring fact the file's readers need (one fact per
	// line). Guidelines 580 -> 578 by the shorter precondition. The hatch is a refusal string, not a
	// surface this row pays for, and the injected context did not grow.
	// 3,398 → 2,253 when the four schema-1 promise fields left the schema (#1458): they were published so a
	// caller could be told to write their section instead, and every request paid ~1,145 characters of schema and
	// prose for inputs a model had to read in order to dismiss. The sentence survives below the schema, at the
	// stray-field boundary where a field the verb does not read is refused anyway, so the decoys #1441 added are
	// what this row no longer buys. Guidelines and the longest bullet did not move.
	// 2,253 -> 2,384 when the eight headings became the team brief's own words (`## Goal`,
	// `## Risks`, `## Verification`, `## Steps`), and 2,488 with the
	// two the brief has and this contract did not: `## Rules` (optional) and
	// `## Contracts`. The description names each section, so a section costs its name
	// and nothing else; the guidelines and the longest bullet did not move.
	// 2,488 -> 2,202 and 578 -> 512 at #1641: the grammar the description restated — the kind line,
	// the `— gate:`/`— guard:` marks, the `— files:` sentence — is the skeleton's and the shape rows',
	// printed by `enter`, and `approve` left the guideline list with the verb.
	{ tool: "plan", max: 2_202, guidelines: 512, longest: 122 },
	// 2,757 → 3,397 for #1693; 2,692 for #1695: two shapes leave the description and their schema rows.
	{ tool: "subagent", max: 2_692, guidelines: 527, longest: 137 },
	{ tool: "job", max: 2_670, guidelines: 431, longest: 128 },
	{ tool: "watch", max: 2_509, guidelines: 382, longest: 116 },
	{ tool: "worktree", max: 2_017, guidelines: 534, longest: 177 },
	// 1,889 -> 1,857 when `scope` stopped claiming it is used by four actions: `list` reads it too,
	// and the sentence that named the four was longer than the one that names what the field does.
	{ tool: "memory", max: 1_857, guidelines: 474, longest: 108 },
	// 1,639 → 1,581 for #1621: the description gained the no-UI answer it now keeps in every session,
	// paid by the paragraph restating what `options`, `multiSelect` and an absent `options` already say.
	{ tool: "question", max: 1_581, guidelines: 380, longest: 144 },
	{ tool: "send_wechat", max: 1_232, guidelines: 390, longest: 178 },
	{ tool: "code_review", max: 1_143, guidelines: 293, longest: 102 },
	// Measured at the commit that published the caps (#898): the row exists so the sentence naming the
	// configured body cap cannot grow without a gate saying so. `longest` is the second guideline (90),
	// not the surface's first impression of it.
	{ tool: "web_fetch", max: 2_195, guidelines: 208, longest: 90 },
	// 1,381 -> 1,211 at #959: the description stated its whole-list rule (the `todos` field's own
	// sentence) and its status list (the enum inside `parameters`) a second time, and paid 170
	// characters on every request for the copy. A single-verb tool earns a row when it outgrows the
	// measured ones — and nothing else would hold this one: the missing-row case walks only tools
	// with an `action`, so this surface drifts like any other unless the table names it.
	{ tool: "todo", max: 1_211, guidelines: 356, longest: 177 },
];

describe("the always-on tool surfaces", () => {
	test("every verb-shaped tool is measured, and every ceiling names a registered tool", async () => {
		const tools = await registeredTools();
		const rows = new Set(CEILINGS.map((ceiling) => ceiling.tool));
		const missing = tools
			.filter((tool) => tool.parameters?.properties?.action !== undefined && !rows.has(tool.name))
			.map((tool) => tool.name);
		expect(missing, "add a measured row to CEILINGS").toEqual([]);
		const unknown = [...rows].filter((name) => !tools.some((tool) => tool.name === name));
		expect(unknown, "a ceiling for a tool this package does not register").toEqual([]);
	});

	test("holds each surface to its ceiling", async () => {
		const offenders: string[] = [];
		for (const ceiling of CEILINGS) {
			const tool = await toolNamed(ceiling.tool);
			const measured = surface(tool);
			if (measured > ceiling.max) offenders.push(`${ceiling.tool}: ${measured} > ${ceiling.max}`);
		}
		expect(offenders, "fund an addition by deleting a restatement, not by raising the ceiling").toEqual([]);
	});

	test("keeps each guideline to a bullet-sized line, in every measured tool", async () => {
		// Before #821 this bound was three copies of one case over three tools, so a surface that
		// joined the table arrived with no bullet bound at all — and two of the seven that joined
		// had a 177 and a 178-character bullet in place. The bound is now one case over the table,
		// and each row carries its own longest rather than the package adopting a number four
		// unmeasured surfaces would fail.
		const offenders: string[] = [];
		for (const ceiling of CEILINGS) {
			const tool = await toolNamed(ceiling.tool);
			const joined = tool.promptGuidelines.join("\n").length;
			if (joined > ceiling.guidelines) offenders.push(`${ceiling.tool}: guidelines ${joined} > ${ceiling.guidelines}`);
			for (const guideline of tool.promptGuidelines) {
				if (!guideline.endsWith(".")) offenders.push(`${ceiling.tool}: a guideline does not end with a full stop`);
				if (guideline.length > ceiling.longest) {
					offenders.push(`${ceiling.tool}: a guideline is ${guideline.length} > ${ceiling.longest}`);
				}
			}
		}
		expect(offenders).toEqual([]);
	});
});

describe("the generic tool surfaces", () => {
	test("carry no round vocabulary", async () => {
		// `git`, `todo`, `subagent` and `worktree` are offered outside any round, so a round word
		// in one of them teaches a door or a gate a solo session does not have.
		const roundWord =
			/\b(cards?|boards?|rounds?|teams?|seats?|lanes?|backlogs?|executes?|claims?|parks?|sweeps?|mails?|peers?|signs?|lands?)\b/i;
		const offenders: string[] = [];
		for (const name of ["git", "todo", "subagent", "worktree"]) {
			const tool = await toolNamed(name);
			const text = [
				tool.description,
				tool.promptSnippet,
				tool.promptGuidelines.join("\n"),
				JSON.stringify(tool.parameters ?? {}),
			].join("\n");
			const match = text.match(roundWord);
			if (match !== null) offenders.push(`${name}: ${match[0]}`);
		}
		expect(offenders, "a generic tool must not teach the round").toEqual([]);
	});
});

describe("the card tool surface", () => {
	test("keeps every verb in the description, in the table's order", async () => {
		// A verb the schema accepts but the description never names is one a model finds by guessing.
		const tool = await toolNamed("card");
		for (const verb of CARD_VERBS.actions) expect(tool.description).toContain("`" + verb + "`");
	});

	test("names an id for the verbs that take one, and lets the collection name none", async () => {
		// One tool and two shapes: `list`, `add` and `sweep` are the board, and every other verb picks a
		// card by id — so the id is published once, optional, and each half refuses its own absence.
		const card = await toolNamed("card");
		expect(card.parameters?.required).toEqual(["action"]);
		expect(card.parameters?.properties?.id).toBeDefined();
	});

	test("says how both list fields are cleared", async () => {
		const fields = (await toolNamed("card")).parameters?.properties;
		expect(fields?.paths?.description).toContain("`[]` clears");
		expect(fields?.dependsOn?.description).toContain("`[]` clears");
	});

	test("states the order once, in the tool a card is worked with", async () => {
		// No verb doc can say the order, and a checklist stopping at `execute` leaves the second
		// signature to a paragraph read only at `done`: one bullet carries the whole route.
		const order = (await toolNamed("card")).promptGuidelines.filter((guideline) => guideline.includes("`present`"));
		expect(order).toHaveLength(1);
		for (const verb of ["take", "contract", "execute", "done"]) expect(order[0]).toContain("`" + verb + "`");
	});

	test("names no retired verb in its surface", async () => {
		const card = await toolNamed("card");
		const action = card.parameters?.properties?.action;
		const text = [
			card.description,
			...card.promptGuidelines,
			...Object.values(card.parameters?.properties ?? {}).map((node) => node.description ?? ""),
		].join("\n");
		expect(RETIRED_CARD_ACTIONS.length).toBeGreaterThan(0);
		for (const retired of RETIRED_CARD_ACTIONS) {
			expect(action?.enum ?? []).not.toContain(retired);
			expect(text).not.toContain(`\`${retired}\``);
		}
	});
});

describe("the team tool surface", () => {
	test("names every action in its description", async () => {
		// The prose and the schema cannot drift apart: every verb a caller can pass is one the
		// description tells it about.
		const tool = await toolNamed("team");
		for (const action of ["status", "send", "read", "join", "claim"]) {
			expect(tool.description).toContain(`\`${action}\``);
		}
		// The membership is the tool's own verb since #1607, and the description still names the door from
		// the round's own constant, so a model reads where it lives rather than discovering it from a refusal.
		expect(tool.description).toContain(JOIN_LABEL);
	});

	test("says what the one read does, in the sentence the verb list carries", async () => {
		// `read` marks what it showed as told and keeps every file, which is the difference between losing
		// mail and keeping it. Since #1607 the sentence is the verb table's, which the description prints
		// whole, so the `action` field says only that the choice is the description's to explain.
		const tool = await toolNamed("team");
		expect(tool.description).toContain("marks what it showed");
		expect(tool.parameters?.properties?.action?.description).toContain("description lists");
	});
});

describe("the round's lines", () => {
	test("the seat's line stays inside its own ceiling, every turn", () => {
		// Paid every turn while the seat is held, so the ceiling is the mode's price, and the literals are here
		// as well as in the constant. #1045 cut the line from six clauses to four; 620 → 521 is the worst case
		// measured, of forty cards in every group. Four lines exactly, as in the block's own suite — a looser
		// count here is how a fifth line lands while that suite is green (#1749).
		const many = Array.from({ length: 40 }, (_, index) => `#${100 + index}`);
		const line = buildLeadContext({
			authority: "lead",
			standing: { kind: "held", holder: "gavin", left: 14 * 60_000, mine: true },
			approve: many,
			requested: many,
			review: many,
			land: many,
			untold: many,
			pool: many,
			ready: many,
			blocked: many.map((ref) => ({ ref, why: "x".repeat(200) })),
			mail: 12,
			peers: many,
			gates: { plan: 0, review: 0, land: 0 },
			escalations: [],
		});
		expect(MAX_LEAD_CHARS).toBe(521);
		expect(MAX_LEAD_LINES).toBe(4);
		expect(line.length).toBeLessThanOrEqual(521);
		expect(line.split("\n")).toHaveLength(4);
		expect(line.startsWith(LEAD_CONTEXT_MARKER)).toBe(true);
		expect(line).toContain("/lead");
	});

	test("the first-turn line stays inside its own ceiling", () => {
		// Injected once per session, before its first turn: it is spent once, but it is spent in
		// every session that holds a card, so it is held to the same kind of budget as plan mode.
		const held = [1, 2, 3, 4, 5].map((n) => numberedCard(String(n), { lane: "plan", owner: { label: "api-core" } }));
		const line = buildBoardContext(held) ?? "";
		expect(line.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);
		expect(line.split("\n").length).toBeLessThanOrEqual(MAX_CONTEXT_CARDS + 2);
	});
});
