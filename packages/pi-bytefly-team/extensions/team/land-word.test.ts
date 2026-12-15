/**
 * `/board land <id>` — the keyboard's door to the trunk (#1736).
 *
 * The door itself is `land-door.test.ts`'s subject: this suite owns the one word in front of it.
 * Three facts are the word's own, and none of them is git's — that it lands as the person whose
 * keyboard typed the line, that it reports the phase it is in on the composer's border rather than
 * announcing phases it has not reached, and that a refusal reaches the terminal in the command's
 * voice rather than the tool's.
 *
 * The card is `land-door.test.ts`'s signed shape, rebuilt here rather than shared: `test/helpers/` is
 * outside this card's paths, and a fixture a landing case reshapes is one the next case reads wrong.
 */

import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { promiseEvidence } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { type BorderStatus, onBorderStatus } from "@gavin-hu/pi-bytefly/lib/host/rails.ts";
import { PLAN_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import type { LandStore } from "./card/land-door.ts";
import type { BoardStore } from "./card/door.ts";
import type { Door, WordParse } from "./commands.ts";
import { LANDED_TYPE, landingBorder, landLine } from "./land.ts";
import { boardCard } from "../../../../test/helpers/fixtures/board-cards.ts";
import { fakeBoardSession, pageWithNoRecording } from "../../../../test/helpers/board-command.ts";
import { type Sent, signBus } from "../../../../test/helpers/board-signs.ts";
import { stubDeferred } from "../../../../test/helpers/board.ts";
import { fakeCtx } from "../../../../test/helpers/context.ts";
import { createFakePi } from "../../../../test/helpers/fakes.ts";
import { type Answer, cleanLanding, fakeGit, REVIEWED, SUBJECT } from "../../../../test/helpers/land-git.ts";

/** A card in `execute` whose sign names the tree the scripted landing carries. */
const SIGNED: Card = boardCard("856", {
	lane: "execute",
	title: "team: land is a reviewed card's verb, not a mode exit",
	paths: ["extensions/team/actions.ts"],
	owner: { label: "jack" },
	review: {
		by: "gavin",
		at: 10,
		verified: {
			cmd: "true",
			exit: 0,
			at: 10,
			root: "/tree",
			branch: "worktree-one",
			sha: REVIEWED,
			subject: SUBJECT,
		},
		evidence: promiseEvidence({}),
	},
} as Partial<Card>);

/** The board a case reads: the card it answers with, and the writes it is asked to make. */
function landingBoard(card: Card | undefined, dir: string): LandStore & { dir: string; lockDir: () => string } {
	return {
		dir,
		// The renewal asks the board for the lock directory the lease is written under (#1750).
		lockDir: () => dir,
		read: async () => card,
		// The landing's two writes — the tree before the push, the close after it — answered the way the
		// store answers them: the card this pass read, with the lane the close derives.
		mutate: async () =>
			card === undefined
				? { ok: false, error: "no card" }
				: { ok: true, card: { ...card, lane: "done" }, changed: true, dropped: false, archived: false },
	};
}

/** A scripted landing, the bus that takes the holder's notice, and the host the door runs on. */
function host(script: Record<string, Answer | Answer[]> = cleanLanding(), plan = true) {
	const git = fakeGit(script);
	const sent: Sent[] = [];
	const fake = createFakePi({
		// A TUI pane draws a border only when `plan` is loaded: `attachModeKey` installs the mode editor then,
		// and that editor is the one subscriber to the status (#1769).
		allTools: plan ? [{ name: PLAN_TOOL }] : [],
		exec: async (_command: string, args: string[], options?: { cwd?: string }) => {
			const result = await git.run(args, { cwd: options?.cwd ?? "/checkout" });
			return { stdout: result.stdout, stderr: result.stderr, code: result.code };
		},
	});
	// `customMessages` is the transcript: what the word pushed the session to draw, in order.
	return { pi: fake.pi, sent, landed: fake.customMessages, notify: signBus({ sent, delivered: "jack" }) };
}

/** The command's door: one session whose board is the fake above, and a page the word never touches. */
function doorFor(board: LandStore & { dir: string; lockDir: () => string }, seams: ReturnType<typeof host>): Door {
	// A `BoardSession` whose store is this case's: the landing reads and writes exactly these two methods,
	// and every other member is the fixture's answer — no seat record, no roster, no crossing.
	const session = { ...fakeBoardSession(), store: async () => board as unknown as BoardStore };
	return {
		pi: seams.pi,
		session,
		page: pageWithNoRecording(),
		defer: stubDeferred(),
		notify: seams.notify,
	};
}

/** The words a line is parsed into, as `commands.ts` hands them to a word. */
function parsed(card?: string): WordParse {
	return { ...(card === undefined ? {} : { card }), flags: new Map(), extra: [] };
}

describe("/board land — the keyboard's landing", () => {
	test("lands the card as the person, and reports each phase on the border", async () => {
		const dir = mkdtempSync(join(tmpdir(), "land-word-"));
		const board = landingBoard(SIGNED, dir);
		const seams = host();
		const published: Array<BorderStatus | undefined> = [];
		onBorderStatus(seams.pi, (status) => published.push(status));
		const { ctx, notifications } = fakeCtx({ cwd: dir, sessionId: "s-command" });
		const line = await landLine(doorFor(board, seams), ctx, parsed("856"));
		// The glance, and the whole of what the terminal gets: the record is the transcript's.
		expect(line.text).toBe("board: #856 landed — merge 44444444");
		expect(line.tone).toBe("info");
		// The record the door wrote, verbatim and whole: the merge, the proof, the push, the close and the
		// claims — one message, so a repaint minutes later cannot replace it.
		expect(seams.landed).toHaveLength(1);
		const message = seams.landed[0]?.message;
		expect(message?.customType).toBe(LANDED_TYPE);
		expect(message?.display).toBe(true);
		expect(message?.content).toBe(
			`board: Landed: merge 44444444 — ${SUBJECT}\nproof: extensions/team/lead-gate.test.ts 59/0\npublished: origin main\nbranch: deleted the branch \`worktree-one\` it landed\nclosed: #856 is done\n  jack was told`,
		);
		// Each phase the verb reached, in its own order, and the clear after the last: the border says what
		// the landing is doing while it does it (#1769).
		expect(published.map((status) => status?.text)).toEqual([
			"▸ landing #856 · fetch",
			"▸ landing #856 · arena",
			"▸ landing #856 · merge",
			"▸ landing #856 · push",
			undefined,
		]);
		// No toast at all: the four nouns this word used to announce, one of them never even run, are gone.
		expect(notifications).toEqual([]);
	});

	test("refuses a line that names no card, naming the word's shape", async () => {
		const dir = mkdtempSync(join(tmpdir(), "land-word-"));
		const seams = host();
		const { ctx } = fakeCtx({ cwd: dir, sessionId: "s-command" });
		const line = await landLine(doorFor(landingBoard(SIGNED, dir), seams), ctx, parsed());
		expect(line.text).toBe("board: land needs a card id — e.g. /board land 4");
		expect(seams.landed).toHaveLength(0);
	});

	test("says the landing started in a pane with no border, once", async () => {
		// A TUI pane without `plan` has no mode editor, so nothing subscribes to the status: the fallback is
		// the one line that says it began, fired at the first phase and never again (#1769).
		const dir = mkdtempSync(join(tmpdir(), "land-word-"));
		const seams = host(cleanLanding(), false);
		const published: Array<BorderStatus | undefined> = [];
		onBorderStatus(seams.pi, (status) => published.push(status));
		const { ctx, notifications } = fakeCtx({ cwd: dir, sessionId: "s-command" });
		const line = await landLine(doorFor(landingBoard(SIGNED, dir), seams), ctx, parsed("856"));

		expect(line.text).toBe("board: #856 landed — merge 44444444");
		expect(notifications).toEqual(["board: landing #856 — fetch"]);
		// Nothing is published to a bus nobody reads: the phase fires, and the fallback answers it with a line.
		expect(published).toEqual([]);
	});

	test("prints the door's refusal in the command's voice, and leaves the transcript alone", async () => {
		const dir = mkdtempSync(join(tmpdir(), "land-word-"));
		const planned = { ...SIGNED, lane: "plan" as const };
		const seams = host();
		const published: Array<BorderStatus | undefined> = [];
		onBorderStatus(seams.pi, (status) => published.push(status));
		const { ctx } = fakeCtx({ cwd: dir, sessionId: "s-command" });
		const line = await landLine(doorFor(landingBoard(planned, dir), seams), ctx, parsed("856"));
		// The sentence is the door's, and the word only prefixes it: a rule stated twice is a rule that drifts.
		expect(line.text).toStartWith("board: #856 is in plan; a landing is what its spot-check opened");
		expect(line.tone).toBe("info");
		// Nothing moved the trunk, so nothing owes the transcript a record: a refusal stays a line.
		expect(seams.landed).toHaveLength(0);
		// And nothing owes the border a phase: the door refused before the verb reached one.
		expect(published).toEqual([]);
	});
});

describe("landingBorder", () => {
	/** The border's bus, its clock, and the tick a test advances by hand: no real timer in a suite. */
	function borderHarness() {
		const { pi } = createFakePi();
		const published: Array<BorderStatus | undefined> = [];
		onBorderStatus(pi, (status) => published.push(status));
		let now = 0;
		let tick: (() => void) | undefined;
		let cancelled = false;
		const border = landingBorder(pi, "856", {
			now: () => now,
			schedule: (fn) => {
				tick = fn;
				return () => {
					cancelled = true;
				};
			},
		});
		return {
			border,
			published,
			cancelled: () => cancelled,
			advance(ms: number) {
				now += ms;
				tick?.();
			},
			show: () => published.at(-1),
		};
	}

	test("counts the phase's own seconds, and restarts the clock at the next phase", () => {
		const h = borderHarness();
		h.border.show("merge");
		expect(h.show()?.text).toBe("▸ landing #856 · merge");
		expect(h.show()?.brief).toBe("▸ merge");

		h.advance(9000);
		expect(h.show()?.text).toBe("▸ landing #856 · merge 9s");

		// The clock is the phase's: the verb reached `push` a moment ago, not thirteen seconds ago.
		h.border.show("push");
		expect(h.show()?.text).toBe("▸ landing #856 · push");
		h.advance(4000);
		expect(h.show()?.text).toBe("▸ landing #856 · push 4s");
	});

	test("clears the status and stops ticking, and never clears one it did not show", () => {
		const untold = borderHarness();
		untold.border.clear();
		expect(untold.published).toEqual([]);

		const h = borderHarness();
		h.border.show("fetch");
		h.border.clear();
		expect(h.show()).toBeUndefined();
		expect(h.cancelled()).toBe(true);

		// A tick after the clear says nothing, because the phase is gone rather than merely unpainted.
		const before = h.published.length;
		h.advance(1000);
		expect(h.published).toHaveLength(before);
	});
});
