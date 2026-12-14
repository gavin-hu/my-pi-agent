/**
 * `/board land <id>` — the keyboard's door to the trunk (#1736).
 *
 * The door itself is `land-door.test.ts`'s subject: this suite owns the one word in front of it. Three
 * facts are the word's own, and none of them is git's — that it lands as the person whose keyboard typed
 * the line, that it says so before a merge that takes minutes rather than after it, and that a refusal
 * reaches the terminal in the command's voice rather than the tool's.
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
import type { LandStore } from "./card/land-door.ts";
import type { BoardStore } from "./card/door.ts";
import type { Door, WordParse } from "./commands.ts";
import { landLine } from "./land.ts";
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
function host(script: Record<string, Answer | Answer[]> = cleanLanding()) {
	const git = fakeGit(script);
	const sent: Sent[] = [];
	const pi = createFakePi({
		exec: async (_command: string, args: string[], options?: { cwd?: string }) => {
			const result = await git.run(args, { cwd: options?.cwd ?? "/checkout" });
			return { stdout: result.stdout, stderr: result.stderr, code: result.code };
		},
	}).pi;
	return { pi, sent, notify: signBus({ sent, delivered: "jack" }) };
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
	test("lands the card as the person, and says it started before the merge", async () => {
		const dir = mkdtempSync(join(tmpdir(), "land-word-"));
		const board = landingBoard(SIGNED, dir);
		const seams = host();
		const { ctx, notifications } = fakeCtx({ cwd: dir, sessionId: "s-command" });
		const line = await landLine(doorFor(board, seams), ctx, parsed("856"));
		expect(line.text).toContain("board: Landed: merge");
		expect(line.text).toContain("closed: #856 is done");
		// The word a person typed answers with what the door did, including the close that left the card done.
		expect(line.tone).toBe("info");
		// A landing cuts an arena, merges and pushes, so the line that says it began comes first: a word that
		// printed nothing until the merge was over would read like a word that did nothing.
		expect(notifications[0]).toContain("landing 856");
	});

	test("refuses a line that names no card, naming the word's shape", async () => {
		const dir = mkdtempSync(join(tmpdir(), "land-word-"));
		const seams = host();
		const { ctx } = fakeCtx({ cwd: dir, sessionId: "s-command" });
		const line = await landLine(doorFor(landingBoard(SIGNED, dir), seams), ctx, parsed());
		expect(line.text).toBe("board: land needs a card id — e.g. /board land 4");
	});

	test("prints the door's refusal in the command's voice", async () => {
		const dir = mkdtempSync(join(tmpdir(), "land-word-"));
		const planned = { ...SIGNED, lane: "plan" as const };
		const seams = host();
		const { ctx } = fakeCtx({ cwd: dir, sessionId: "s-command" });
		const line = await landLine(doorFor(landingBoard(planned, dir), seams), ctx, parsed("856"));
		// The sentence is the door's, and the word only prefixes it: a rule stated twice is a rule that drifts.
		expect(line.text).toStartWith("board: #856 is in plan; a landing is what its spot-check opened");
		expect(line.tone).toBe("info");
	});
});
