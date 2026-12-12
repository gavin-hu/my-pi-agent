/**
 * The board's fixture: this repository's own board, so a capture shows the page as the work
 * actually stands rather than as an invented billing project.
 *
 * The cards are a snapshot — the titles, the types, the paths and the four contract lines are
 * the records this store held at 0.33.0, and the lanes are the ones those facts put them in.
 * What a snapshot leaves out is what a picture has no business publishing: the notes (a
 * session's reasoning) and the `.pi/worktrees` path a card carries while it is being worked.
 * A card that comes to rest in a lane the snapshot has none of — a `blocked` one today — is
 * one the page draws as an empty tray until a later snapshot names one.
 *
 * Shared by `scripts/shots/board.ts` (the page PNGs) and the tool gallery's fixture, so the
 * picture of the page and the picture of the tool cannot drift apart. Nothing here names a real
 * checkout: the store is a temporary directory, and a plan is proved against the plan store on
 * this machine because the gate stats the file the record names. The page itself is served by
 * `test/helpers/board-page.ts`, so this module only holds the cards and the sessions.
 */

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { planForContract } from "@gavin-hu/pi-bytefly-team/extensions/team/card/artifact.ts";
import { provedPlan } from "@gavin-hu/pi-bytefly-team/extensions/team/card/proof.ts";
import { boardConfig, type BoardConfig } from "@gavin-hu/pi-bytefly-team/extensions/team/card/config.ts";
import { DEFAULT_WIP, MAX_WIP } from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";
import { personActor } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import type { CardOp } from "@gavin-hu/pi-bytefly-team/extensions/team/card/answer.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import type { CardType, Priority } from "@gavin-hu/pi-bytefly/lib/record/board/mark.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import type { WaitingMail } from "@gavin-hu/pi-bytefly/lib/record/session/ledger.ts";
import { type BoardStore, createStore } from "@gavin-hu/pi-bytefly-team/extensions/team/card/door.ts";
import { resolvePlanArg } from "@gavin-hu/pi-bytefly/lib/record/plans/paths.ts";
import { fixturePlanName, fixturePlanPath } from "./board.ts";

/**
 * The sessions the snapshot's cards belong to, each with the id its record and its mail share.
 *
 * The names are the team's own, which is what a card's owner label carries: one list, because a
 * roster row and a card that name the same person must be the same record.
 */
export const LEAD: Actor & { id: string } = { id: "s-lead", label: "gavin" };
export const JACK: Actor & { id: string } = { id: "s-jack", label: "jack" };
export const MIKE: Actor & { id: string } = { id: "s-mike", label: "mike" };
export const LILY: Actor & { id: string } = { id: "s-lily", label: "lily" };
export const TOM: Actor & { id: string } = { id: "s-tom", label: "tom" };
export const SAM: Actor & { id: string } = { id: "s-sam", label: "sam" };

/**
 * The cards the fixture publishes, in the order they are created.
 *
 * A landed card is `done`, an approved one `execute`, and a card nobody claimed is in the pool,
 * which is the shipped rule (`laneOf`) rather than a lane written here: the seed drives each card
 * through the doors and the lane falls out of the facts it recorded.
 */
/** One card the snapshot publishes: the record's own words, and the lane the seed drives it to. */
export interface CardSpec {
	title: string;
	paths: string[];
	lane: "backlog" | "plan" | "execute" | "blocked" | "done";
	type?: CardType;
	priority?: Priority;
	owner?: Actor & { id: string };
	/** The four lines the card records, verbatim from this repository's board. */
	contract?: { goal: string; acceptance: string; scopeOut: string; verify: string };
}

export const FIXTURE_CARDS: readonly CardSpec[] = [
	{
		title: "tui: a status chip adds a row under Pi's footer, so a bytefly-off board still loses its closing rule",
		paths: ["lib/surface/tui", "extensions/bytefly/footer", "scripts/boards-live.ts"],
		lane: "backlog",
		type: "bug",
	},
	{
		title: "release: 0.33.0, tagged, released and dispatched",
		paths: ["package.json", "CHANGELOG.md", "README.md", "README.zh-CN.md", "assets/screens"],
		lane: "backlog",
		type: "chore",
	},
	{
		title: "board: the fixtures restate no fact the shipped code owns, and one gate re-derives them",
		paths: [
			"scripts/tools",
			"scripts/screens",
			"scripts/fixture-parity.test.ts",
			"scripts/screenshots.test.ts",
			"scripts/shots/board.ts",
			"test/suite-manifest.ts",
			"test/tool-rows.test.ts",
			"test/ledger/scripts/screenshots.ts",
			"assets/tools",
			"assets/screens",
		],
		owner: TOM,
		lane: "execute",
		type: "test",
		contract: {
			goal: "The fixture sets restate no fact the shipped code owns unguarded: a parity gate derives each from its owner, and the six wrong facts, the writing of the real agent dir, and the orphan pictures are repaired.",
			acceptance:
				"On the branch, `scripts/fixture-parity.test.ts` names the six wrong facts on main's fixtures and is green after the repairs; the page seed writes only under tmpdir; 13 orphan tool PNGs and frames.json's `agents` are gone; screenshots.test.ts is still 683/13; the recaptured PNGs are committed.",
			scopeOut:
				"Does not seed the gallery through the shipped doors, add a capture:fixtures recorder, read the live store, or add gallery entries for sign/resign/board state/plan present; touches no docs page.",
			verify: "bun test scripts/fixture-parity.test.ts scripts/board-fixture.test.ts && bun run check",
		},
	},
	{
		title: "session: a sender can withdraw an ask nobody can answer, and cannot take a live peer's mail",
		paths: [
			"extensions/session-bus",
			"lib/record/session",
			"docs/extensions/session-bus.md",
			"test/suite-manifest.ts",
			"test/tool-caps.test.ts",
		],
		owner: MIKE,
		lane: "execute",
		priority: "low",
		type: "feature",
		contract: {
			goal: "A sender can end an ask nobody can answer — `session withdraw <id>` takes the copies no live record holds, never a live peer's mail, and refuses an ask that is not its own.",
			acceptance:
				"`session withdraw <id>` removes only the copies of an ask sitting in inboxes no live record holds; a copy a live peer holds survives and that peer is named in the result; an ask this session did not send is refused with nothing removed — and the refusal is the first case in the suite, before any removal path exists.",
			scopeOut:
				"What `replyTo` does, the overdue threshold, the message file's shape, deleting a copy a live record holds, rewriting an ask to mark it withdrawn, and the `peer gone` line another card owns.",
			verify: "bun run check",
		},
	},
	{
		title:
			"bytefly: a pack without bytefly still spends 2 footer rows, so dockSlot hands a screen rows-1 and it overruns",
		paths: [
			"lib/surface/tui/dock.ts",
			"lib/surface/tui/dock.test.ts",
			"lib/surface/tui/screen-session.test.ts",
			"lib/surface/tui/README.md",
			"test/suite-manifest.ts",
			"test/helpers/fixtures/footer.ts",
			"docs/design-system.md",
		],
		owner: LILY,
		lane: "execute",
		type: "bug",
		contract: {
			goal: "A pack without bytefly still spends the host's 2-row footer, so dockSlot must not hand a docked screen the whole terminal.",
			acceptance:
				"With bytefly off and no status chip up, a docked board ends on its closing rule at 36, 24 and 18 rows; `dockSlot` prices a 36-row terminal at 33 with nothing registered; the bytefly-on and resize sweeps are unchanged.",
			scopeOut:
				"Does not price Pi's extension-status row that a chip adds under the footer; does not touch scripts/boards-live.ts; does not retune DOCK_EDGE or FOOTER_ROWS; adds no fixture standing in for the host's footer.",
			verify: "bun test lib/surface/tui/dock.test.ts",
		},
	},
	{
		title: "test: the fixture directory is curated — dead doubles deleted, one harness each, and the rules gated",
		paths: ["test", "extensions", "lib"],
		owner: JACK,
		lane: "done",
		type: "test",
		contract: {
			goal: "Curate test/helpers/fixtures/: remove what no suite reads, unshadow the three stems, and gate the rules in a new root contract.",
			acceptance:
				"Every fixture module is reached and every export read by a suite, no fixture shares a stem or export name with a shared helper, and test/fixtures.test.ts fails a new dead fixture or export.",
			scopeOut:
				"Rewriting a double's behaviour, moving a shared fixture out of fixtures/, and gating harness shape or teardown ownership mechanically.",
			verify: "bun run check",
		},
	},
	{
		title: "scripts: drop the committed temp picker, give boards-live a door, and hold the Layout table with a case",
		paths: ["scripts", "test/gates/rules", "test/suite-manifest.ts", "package.json", "extensions/bytefly/index.ts"],
		owner: JACK,
		lane: "done",
		type: "chore",
		contract: {
			goal: "Curate scripts/: delete the dead temp picker, declare and door boards-live, fix its per-height report, and gate the README Layout table.",
			acceptance:
				"No temp file under scripts/, `verify:boards` is a declared command with a Commands row reading FOOTER_ROWS through bytefly's entry, each height's misses print under their own height, and the new Layout case fails a scripts module with no row.",
			scopeOut:
				"Running the sweep in the gate, fixing the --no-chrome defects, extracting the shots' fixture project, and moving FOOTER_ROWS into lib/ unless ENTRY_BUDGET refuses the entry door.",
			verify: "bun run check",
		},
	},
	{
		title: "session: an ask to a peer that has left counts as overdue for ever, and nothing withdraws it",
		paths: [
			"lib/record/session/ledger.ts",
			"lib/record/session/ledger.test.ts",
			"lib/record/session/roster.ts",
			"lib/record/session/roster.test.ts",
			"lib/record/session/roster-read.ts",
			"extensions/team/lead-context.ts",
			"extensions/team/lead-context.test.ts",
			"docs/extensions/session-bus.md",
		],
		owner: MIKE,
		lane: "done",
		priority: "low",
		type: "bug",
		contract: {
			goal: "An ask stopped being payable the moment its asker left, and the seat's `OWED:` line now says so: the debt counts only asks a live peer could still answer, and the rest are named `N peer gone` rather than owed.",
			acceptance:
				"The seat's `OWED:` line counts only asks a live peer could still answer and prints the rest as `N peer gone` — alone when nothing is left to pay, never as `0 overdue`; the ledger splits the debt by the asker's liveness and the roster row carries the count; the ledger and row suites cover both, and the block stays inside its caps.",
			scopeOut:
				"`session withdraw`, which a later card owns — a write path over another session's mail, with its own falsifier (the refusal, not the deletion). Also: what `replyTo` does, the overdue threshold, the message file's shape, and deleting a copy a live record holds.",
			verify: "bun run check",
		},
	},
	{
		title: "gates: one law registry and one ratchet replace 48 root drivers and three budget shapes",
		paths: [
			"test/gates",
			"test/helpers/ratchet.ts",
			"test/helpers/ratchet.test.ts",
			"test/suite-manifest.ts",
			"test/dependencies.test.ts",
			"test/ledger",
			"scripts/check.ts",
			"AGENTS.md",
			"extensions/team/card/verify.ts",
			"extensions/team/card/verify.test.ts",
		],
		owner: SAM,
		lane: "done",
		type: "refactor",
		contract: {
			goal: "Stop building the gates by copy: one law per export behind one registry with a universal bite case, and one ratchet over `{ key, height, why? }` in place of `LONG_MODULES`, `FAN_OUT`, the suite ledger reader and `ENTRY_BUDGET`.",
			acceptance:
				"`test/gates/` holds one law per export behind one registry, and `test/gates/laws.test.ts` proves every law empty on the real tree and non-empty on its own broken tree; `ROOT_SUITES` holds only the contracts that need more than a tree, under a ceiling that may only fall; the four budget shapes answer through one `test/helpers/ratchet.ts` with their bars, totals and messages unchanged; the landing's size gates run the law suite; `bun run check:all` is green on the merge of `main`.",
			scopeOut:
				"No conversion of the contracts needing the runtime, git, the TypeScript AST or a browser (each named in `test/gates/migration.ts` with its reason); no bar raised; no revert of #1247's per-file ledger rows; no change to what `scripts/check.ts` runs for an ordinary edit; no release.",
			verify:
				"bun test test/gates/ test/helpers/ratchet.test.ts test/dependencies.test.ts extensions/team/card/verify.test.ts && bun run check:all",
		},
	},
];

/**
 * The plan file a spec records on the way out of the pool, spelled as the card records it.
 *
 * The name is the store's — a stamp and the card's own title — because the shipped `contract` records
 * a plan's name inside this repository's store, and a fixture that invented a path would picture a
 * card the tool cannot make. A lane that cannot leave the pool with one is a broken fixture and says so.
 */
function planOf(spec: CardSpec, planDir: string): string {
	if (spec.lane === "backlog" || spec.lane === "blocked")
		throw new Error(`the fixture card "${spec.title}" leaves the pool with no plan`);
	return fixturePlanPath(planDir, fixturePlanName(spec.title));
}

/** The four lines a spec records when it leaves the pool, and a refusal when it names none. */
function contractOf(spec: CardSpec): { goal: string; acceptance: string; scopeOut: string; verify: string } {
	const contract = spec.contract;
	if (contract === undefined) throw new Error(`the fixture card "${spec.title}" leaves the pool with no contract`);
	return contract;
}

/**
 * The settings the fixture board works by: the lanes hold the default numbers, and the cards
 * that need a sign are signed by the person at the keyboard.
 */
// The capture's board is a whole picture: a lane full, two owners holding two cards each. The
// per-session cap would refuse the seed, so it is lifted here rather than in the page.
const FIXTURE_CONFIG: BoardConfig = boardConfig({ wip: { ...DEFAULT_WIP, perOwner: MAX_WIP } });

/**
 * What a seed wrote, so a caller can undo it and nothing else.
 *
 * `plans` holds the plan files this seed created: a name the store already held is proved but
 * never rewritten, so it is never removed either. That is the one path where a careless close
 * would delete a real plan.
 */
export interface SeededBoard {
	/** The plan files this seed created, by absolute path. */
	plans: string[];
}

/**
 * A store with the fixture's cards in it, and the plans their contracts named.
 *
 * The seed goes through the shipped gates rather than around them: a plan file is written where
 * the record says, `contract`, `approve` and `move` are handed the proof the shipped doors hand
 * them, and a refusal throws. A fixture that cannot seed stops the capture instead of drawing a
 * board nobody would recognise — which is how this fixture once photographed seven unassigned
 * cards after the plan gate learned to prove the file.
 */
export async function seedStore(directory: string, planDir: string, now = Date.now()): Promise<SeededBoard> {
	const store = createStore(directory, { config: FIXTURE_CONFIG });
	await store.ensure();
	// One proof per write, asked where the rule asks it: the store's lock is taken after a door
	// hands the question over, so a fact taken here would be a fact about a moment already gone.
	const provedFor = (file: string) => () => planForContract(planDir, file);
	const recorded = async (card: Card) => provedPlan({ planDir: async () => planDir }, directory, store, card.id);
	/** One step the seed cannot skip: a refused write names the card and what was attempted. */
	const step = async (card: Card, what: string, op: CardOp, actor: Actor, at: number): Promise<Card> => {
		const result = await store.mutate(card.id, op, actor, at);
		if (!result.ok) throw new Error(`${card.title}: ${what} was refused — ${result.error}`);
		return result.card;
	};
	const plans: string[] = [];
	// The files first: the gate proves the plan at the write, so a record naming a file written
	// later would be refused on the way to the very write that records it.
	for (const spec of FIXTURE_CARDS) {
		if (spec.lane === "backlog" || spec.lane === "blocked") continue;
		const file = resolvePlanArg(planDir, planOf(spec, planDir));
		if (existsSync(file)) continue;
		mkdirSync(planDir, { recursive: true });
		writeFileSync(file, `# ${spec.title}\n\nA fixture plan, so the card's record names a file the gate can prove.\n`);
		plans.push(file);
	}
	for (const [index, spec] of FIXTURE_CARDS.entries()) {
		const at = now - (index + 1) * 7 * 60 * 1_000;
		let card = await store.create(
			{
				title: spec.title,
				paths: spec.paths,
				...(spec.priority === undefined ? {} : { priority: spec.priority }),
				...(spec.type === undefined ? {} : { type: spec.type }),
			},
			LEAD,
			at,
		);
		const owner = spec.owner ?? LEAD;
		if (spec.owner !== undefined) card = await step(card, "claim", { kind: "claim" }, spec.owner, at + 1_000);
		if (spec.lane === "plan" || spec.lane === "execute" || spec.lane === "done") {
			const file = planOf(spec, planDir);
			const lines = contractOf(spec);
			card = await step(card, "contract", { kind: "contract", artifact: provedFor(file), ...lines }, owner, at + 3_500);
		}
		// The gates are the person's: the holder presents, and the keyboard signs.
		if (spec.lane === "execute" || spec.lane === "done") {
			const approver = personActor();
			const proof = await recorded(card);
			card = await step(
				card,
				"present",
				{ kind: "present", sign: "approve", ...(proof === undefined ? {} : { artifact: proof }) },
				owner,
				at + 3_700,
			);
			card = await step(
				card,
				"approve",
				{ kind: "approve", ...(proof === undefined ? {} : { artifact: proof }) },
				approver,
				at + 3_800,
			);
			// The door records `announced` only after its message settles, so a seed with no bus
			// leaves `told` absent, which the page draws as a sign nobody has heard yet.
			card = await step(card, "announced", { kind: "announced", notice: "approve" }, approver, at + 3_900);
			const move = await recorded(card);
			card = await step(
				card,
				"move to execute",
				{ kind: "move", lane: "execute", ...(move === undefined ? {} : { artifact: move }) },
				owner,
				at + 4_000,
			);
		}
		if (spec.lane === "done") {
			const reviewer = personActor();
			// The contract names a command, so the seed's presentation carries the run that answers for it,
			// and the sign is the person's answer to that ask.
			// The run answers the card's own verify: a review whose command is not the contract's is refused.
			const run = { cmd: contractOf(spec).verify, exit: 0, at: at + 4_200 };
			card = await step(card, "present", { kind: "present", sign: "review", verified: run }, owner, at + 4_200);
			card = await step(card, "review", { kind: "review" }, reviewer, at + 4_200);
			card = await step(card, "announced review", { kind: "announced", notice: "review" }, reviewer, at + 4_300);
			const move = await recorded(card);
			// The seed's sign names no commit, so the close is the one a run outside a repository makes:
			// nothing to prove, which the verdict states rather than leaves out.
			await step(
				card,
				"move to done",
				{
					kind: "move",
					lane: "done",
					...(move === undefined ? {} : { artifact: move }),
					landed: { none: true },
				},
				owner,
				at + 4_400,
			);
		}
	}
	return { plans };
}

/**
 * The bus sessions a capture shows, so the Team tab is photographed with the readers it has:
 * the serving session with mail and listening, the two owners mid-turn or quiet, and the rest
 * live but unread. Every name is one the snapshot's cards wear, because a roster row and a card
 * that name the same person have to be one record.
 */
export function fixtureRoster(now: number): RosterSession[] {
	return [
		{
			id: LEAD.id,
			// The serving session is the page's seat — the board's configured lead — so the page
			// marks this row `you`, and the pin puts it first.
			label: LEAD.label,
			mode: "tui",
			lastSeen: now - 20_000,
			mail: 2,
			watching: { armed: true, wake: true },
		},
		{
			id: JACK.id,
			label: JACK.label,
			mode: "tui",
			lastSeen: now - 5_000,
			mail: 0,
			watching: { armed: false, wake: false },
			// Inside a turn: the one state a heartbeat alone cannot show.
			turnAt: now - 5_000,
		},
		{ id: MIKE.id, label: MIKE.label, mode: "tui", lastSeen: now - 42 * 60_000, mail: 0 },
		{ id: LILY.id, label: LILY.label, mode: "tui", lastSeen: now - 90_000, mail: 1 },
		{ id: TOM.id, label: TOM.label, mode: "tui", lastSeen: now - 210_000, mail: 1 },
		{ id: SAM.id, label: SAM.label, mode: "print", lastSeen: now - 600_000, mail: 0 },
	];
}

/**
 * The mail a capture shows waiting: one row per clause the pane draws, in the reader's own order.
 *
 * A debt is somebody's to answer, so the rows are addressed to the fixture's own sessions and
 * speak about the cards the snapshot holds.
 */
export function fixtureWaiting(now: number): WaitingMail[] {
	return [
		{
			id: "m-1",
			from: MIKE.id,
			fromLabel: MIKE.label,
			kind: "ask",
			key: "a1b2c3d",
			// A message names the card it is about, which is the rail's first row: the desk is where a reader
			// answers "which card is this ask about" without leaving the page.
			about: "#3",
			paths: ["packages/pi-bytefly/lib/record/session/ledger.ts"],
			to: [{ id: LEAD.id, label: LEAD.label }],
			text: "does the withdraw refusal run before any removal path in the suite?",
			at: now - 9 * 60_000,
		},
		{
			id: "m-2",
			from: LILY.id,
			fromLabel: LILY.label,
			kind: "event",
			to: [{ id: LEAD.id, label: LEAD.label }],
			text: "dock fix pushed: 36, 24 and 18 rows all end on the closing rule",
			at: now - 4 * 60_000,
		},
		{
			id: "m-3",
			from: LEAD.id,
			fromLabel: LEAD.label,
			kind: "handoff",
			to: [{ id: TOM.id, label: TOM.label }],
			text: "take the fixture parity gate; the six wrong facts are named on the card",
			at: now - 2 * 60_000,
		},
	];
}

/**
 * A fixture board in a temp directory, with a plan store of its own beside it.
 *
 * The plans are proved rather than faked — the gate stats the file the record names — so the seed
 * writes them, inside the same temp directory the board lives in and gone with it. Nothing here
 * touches the real agent directory: a page whose seed wrote this machine's store was publishing a
 * picture the fixture header called synthetic, and it has no reason to now that a card records a
 * plan's *name* instead of a path a reader would want to see spelled in full.
 */
export async function fixtureBoard(now = Date.now()): Promise<{ directory: string; store: BoardStore; close(): void }> {
	const directory = mkdtempSync(join(tmpdir(), "pi-board-shot-"));
	const seeded = await seedStore(directory, join(directory, "plans"), now);
	return {
		directory,
		store: createStore(directory, { config: FIXTURE_CONFIG }),
		close() {
			rmSync(directory, { recursive: true, force: true });
			for (const plan of seeded.plans) rmSync(plan, { force: true });
		},
	};
}
