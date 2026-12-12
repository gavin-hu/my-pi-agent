/**
 * The rules' clause at the turn start: the line it fits, the seam that answers it, and the once.
 *
 * `lib/record/workflow/stale-rule.test.ts` owns the guard and its refusal; this suite owns what #1172 added
 * in front of it — the same answer said as one clause on the turn's own line, taken from a baseline
 * laid down at `session_start` rather than at the first write. Since #1173 the seam is the session's,
 * so what a case here proves is that one function answers *both* halves: the turn's clause and the
 * write's refusal.
 *
 * What no case here can prove, and why. The baseline is `stale-rule.ts`'s own module evaluation, and
 * this suite imports that module for its digest — so its baseline is already taken when the first case
 * runs, and deleting the prime call would fail nothing. What is pinnable, and pinned below, is that
 * `session_start` *asks*: a session wrapper's `primeRules` is a call a case can count. Nor can a case
 * make a module load fail, so "a rejected preload is not remembered" stays `lib/host/lazy.ts`'s rule,
 * tested there.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import type { BoardSession } from "./card/session.ts";
import { digestOf, RULE_SOURCES } from "./card/stale-rule.ts";
import { boardHarness } from "../../../../test/helpers/board.ts";
import { pageWithNoRecording } from "../../../../test/helpers/board-command.ts";
import { withEnv } from "../../../../test/helpers/env.ts";
import { numberedCard } from "../../../../test/helpers/fixtures/board-cards.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { buildBoardContext, MAX_BULLET_CHARS, MAX_CONTEXT_CHARS } from "./board-context.ts";
import { registerRound as board } from "./round.ts";
import { STALE_RULE_NOTE } from "./stale-note.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const CORE: Actor = { id: "s-core", label: "billing-core" };
/** A digest no tree produces, so the seam says "the disk moved" without touching a file. */
const ELSEWHERE = "0".repeat(64);
const ENABLED = { [ENV_DISABLED_EXTENSIONS]: "" };

describe("the clause on the turn's line", () => {
	test("fits the line it rides, and says the count beside it", () => {
		const many = [1, 2, 3, 4, 5].map((n) => numberedCard(String(n), { lane: "plan" }));
		const line = buildBoardContext(many, [STALE_RULE_NOTE]);
		expect(line).toContain(`- ${STALE_RULE_NOTE}`);
		expect(line?.length ?? 0).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);
		// The clause is one bullet, so it may not be longer than a bullet: `fitLine` would clip it and
		// the reader would get half a sentence about a restart.
		expect(STALE_RULE_NOTE.length).toBeLessThanOrEqual(MAX_BULLET_CHARS);
		expect(line).toContain("5 cards are yours");
	});
});

/** One turn start, as the host runs it, with the message its last handler returned. */
async function turn(harness: ReturnType<typeof boardHarness>): Promise<{ content: string } | undefined> {
	let message: { content: string } | undefined;
	for (const handler of harness.fake.handlers.get("before_agent_start") ?? []) {
		message = ((await handler({}, harness.ctx)) as { message: { content: string } } | undefined)?.message;
	}
	return message;
}

/** The factory over a fresh board, with its rules' baseline taken at the host's start. */
async function startedBoard(seam: () => string | undefined, session?: (runtime: BoardSession) => BoardSession) {
	const harness = boardHarness({ track: temps.track, fingerprint: seam });
	const runtime = session === undefined ? harness.runtime : session(harness.runtime);
	board(harness.fake.pi, { session: runtime, page: pageWithNoRecording() });
	for (const start of harness.fake.handlers.get("session_start") ?? []) await start({}, harness.ctx);
	return { ...harness, runtime };
}

describe("the factory's turn", () => {
	test("says the move once, and only on the turn that finds it", async () => {
		await withEnv(ENABLED, async () => {
			const harness = await startedBoard(() => ELSEWHERE);
			expect((await turn(harness))?.content).toContain(STALE_RULE_NOTE);
			// Nothing held and nothing else to say: the turn after the one that was told is silent.
			expect(await turn(harness)).toBeUndefined();
		});
	});

	test("says nothing when the rules on disk are the ones it holds", async () => {
		await withEnv(ENABLED, async () => {
			const harness = await startedBoard(() => digestOf(RULE_SOURCES));
			const message = await turn(harness);
			expect(message?.content ?? "").not.toContain(STALE_RULE_NOTE);
		});
	});

	test("stales the write through the same seam it says the clause through", async () => {
		await withEnv(ENABLED, async () => {
			const harness = await startedBoard(() => ELSEWHERE);
			// The clause: one sentence, because the disk moved.
			expect((await turn(harness))?.content).toContain(STALE_RULE_NOTE);
			// The refusal: the same answer at the write, which the seam reaches through the session's
			// store open. Two seams is how a board says "restart Pi" on the turn and then writes anyway.
			const store = await harness.runtime.store(harness.cwd);
			const card = await store.create({ title: "One", paths: [] }, CORE, harness.now + 1);
			const refused = await store.mutate(card.id, { kind: "note", text: "late" }, CORE, harness.now + 2);
			expect(refused.ok).toBe(false);
			expect(refused.ok ? "" : refused.error).toContain("restart Pi");
			expect((await store.read(card.id))?.notes).toEqual([]);
		});
	});

	test("takes the baseline at the start, because that is the one call that can", async () => {
		await withEnv(ENABLED, async () => {
			let primed = 0;
			await startedBoard(
				() => ELSEWHERE,
				(runtime) => ({
					...runtime,
					primeRules: async () => {
						primed += 1;
						await runtime.primeRules();
					},
				}),
			);
			// Deleting the `session_start` call would leave this at zero and no other case would notice:
			// the baseline would simply be taken at the first write, which is #1172 again.
			expect(primed).toBe(1);
		});
	});

	test("starts anyway when the baseline could not be taken, and still says the clause", async () => {
		await withEnv(ENABLED, async () => {
			const harness = await startedBoard(
				() => ELSEWHERE,
				(runtime) => ({
					...runtime,
					primeRules: async () => {
						throw new Error("the rules could not be read at the start");
					},
				}),
			);
			// A start that threw here would be a session with no board at all; the load is not remembered,
			// so the turn asks again and the clause still rides it.
			expect((await turn(harness))?.content).toContain(STALE_RULE_NOTE);
		});
	});
});
