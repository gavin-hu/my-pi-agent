/**
 * The rules' clause at the turn start: the line it fits, the seam that answers it, and the once.
 *
 * `lib/workflow/stale-rule.test.ts` owns the guard and its refusal; this suite owns what #1172 added
 * in front of it — the same answer said as one clause on the turn's own line, taken from a baseline
 * laid down at `session_start` rather than at the first write.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { ENV_DISABLED_EXTENSIONS } from "../../lib/host/env.ts";
import type { Actor } from "../../lib/board/contract.ts";
import { digestOf, RULE_SOURCES } from "../../lib/workflow/stale-rule.ts";
import { permissiveStore } from "../../test/helpers/board-flow.ts";
import { boardHarness } from "../../test/helpers/board.ts";
import { pageWithNoRecording } from "../../test/helpers/board-command.ts";
import { tempDir, withEnv } from "../../test/helpers/env.ts";
import { numberedCard } from "../../test/helpers/fixtures/board.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { buildBoardContext, MAX_BULLET_CHARS, MAX_CONTEXT_CHARS } from "./context.ts";
import board from "./index.ts";
import { STALE_RULE_NOTE, staleNote } from "./stale-note.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 10_000;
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

describe("the seam", () => {
	test("answers when the disk moved, and stays quiet when it did not", async () => {
		expect(await staleNote(() => ELSEWHERE)).toBe(STALE_RULE_NOTE);
		expect(await staleNote(() => digestOf(RULE_SOURCES))).toBeUndefined();
	});

	test("a write still refuses the move the turn reported, and leaves the card alone", async () => {
		const dir = temps.track(tempDir("pi-stale-note-"));
		const store = permissiveStore(dir, { fingerprint: () => ELSEWHERE });
		const card = await store.create({ title: "One", paths: [] }, CORE, NOW);

		const refused = await store.mutate(card.id, { kind: "note", text: "late" }, CORE, NOW + 1);

		expect(refused.ok).toBe(false);
		expect(refused.ok ? "" : refused.error).toContain("restart Pi");
		expect((await store.read(card.id))?.notes).toEqual([]);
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
async function startedBoard(seam: () => string | undefined) {
	const harness = boardHarness({ track: temps.track });
	board(harness.fake.pi, { session: harness.runtime, page: pageWithNoRecording(), fingerprint: seam });
	for (const start of harness.fake.handlers.get("session_start") ?? []) await start({}, harness.ctx);
	return harness;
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
});
