/**
 * The `/jobs` table: one key, three tenses, and the rule that a row the verb would refuse has no
 * hint.
 *
 * The invariant is the subject — for every row state, `hint` is defined exactly when `press` would
 * act — because that is the defect the card was opened for: a footer that advertised `x clear
 * finished` on rows it then refused, and a `d or K kill` printed for a session that owned nothing.
 * The screen that presses the table is `jobs-screen.test.ts`'s.
 */

import { describe, expect, test } from "bun:test";
import { jobRecord } from "../../../../../test/helpers/fixtures/job.ts";
import type { JobRecord } from "../types.ts";
import { JOB_VERBS, type JobContext } from "./verbs.ts";

/** The one verb, and a context that records what it was asked to end. */
function table(): { verb: (typeof JOB_VERBS)[number]; ctx: JobContext; dropped: string[] } {
	const dropped: string[] = [];
	const ctx: JobContext = {
		me: "me",
		drop: async (job) => {
			dropped.push(job.id);
			return `Dropped ${job.id}.`;
		},
	};
	const verb = JOB_VERBS[0];
	if (verb === undefined || JOB_VERBS.length !== 1) throw new Error("the table is one verb");
	return { verb, ctx, dropped };
}

/** One row of every state the table has to answer for. */
const rows: ReadonlyArray<{ name: string; job: JobRecord; offered: boolean; asked?: string }> = [
	{
		name: "this session's running",
		job: jobRecord({ id: "j1", sessionId: "me", status: "running" }),
		offered: true,
		asked: "Stop j1 (build)? y/N",
	},
	{
		name: "this session's settled",
		job: jobRecord({ id: "j2", sessionId: "me", status: "failed", exitCode: 1, seen: true, finishedAt: 5 }),
		offered: true,
		asked: "Clear j2 (exit 1)? y/N",
	},
	{
		name: "this session's settled and untold",
		job: jobRecord({ id: "j3", sessionId: "me", status: "failed", exitCode: 1, seen: false, finishedAt: 5 }),
		offered: true,
		asked: "Clear j3? Its outcome was never reported, so it is lost. y/N",
	},
	{
		name: "nobody's, held",
		job: jobRecord({ id: "j9", sessionId: "gone", status: "failed", exitCode: 1, held: true, finishedAt: 5 }),
		offered: true,
		asked: "Take and drop j9? Its outcome was never reported. y/N",
	},
	{ name: "a peer's running", job: jobRecord({ id: "j4", sessionId: "peer", status: "running" }), offered: false },
	{
		name: "a peer's settled",
		job: jobRecord({ id: "j5", sessionId: "peer", status: "exited", exitCode: 0, seen: true, finishedAt: 5 }),
		offered: false,
	},
];

describe("the jobs table", () => {
	test("x is offered exactly where it would act: this session's row, or nobody's", () => {
		const { verb, ctx } = table();
		for (const { name, job, offered } of rows) {
			expect(verb.hint(job, ctx), name).toBe(offered ? (job.status === "running" ? "stop" : "drop") : undefined);
		}
		expect(verb.hint(undefined, ctx)).toBeUndefined();
	});

	test("the question names the tense, and the two losses are said in as many words", () => {
		const { verb, ctx } = table();
		for (const { name, job, asked } of rows) {
			if (asked === undefined) continue;
			const pressed = verb.press(job, ctx);
			expect(pressed.kind, name).toBe("ask");
			expect(pressed.kind === "ask" ? pressed.prompt : "", name).toBe(asked);
		}
	});

	test("a row it refuses answers with the move that would work", () => {
		const { verb, ctx } = table();
		const peer = rows.find((entry) => entry.name === "a peer's running")?.job;
		if (peer === undefined) throw new Error("the fixture lost the peer");
		expect(verb.press(peer, ctx)).toEqual({
			kind: "say",
			text: "j4 is another session's; it is told when it ends.",
		});
		const settledPeer = rows.find((entry) => entry.name === "a peer's settled")?.job;
		if (settledPeer === undefined) throw new Error("the fixture lost the settled peer");
		expect(verb.press(settledPeer, ctx)).toEqual({
			kind: "say",
			text: "j5 is another session's; its outcome is addressed to it.",
		});
		expect(verb.press(undefined, ctx)).toEqual({ kind: "none" });
	});

	test("the run is the row's ending, handed to the one door", async () => {
		const { verb, ctx, dropped } = table();
		const held = rows.find((entry) => entry.name === "nobody's, held")?.job;
		if (held === undefined) throw new Error("the fixture lost the held row");
		const pressed = verb.press(held, ctx);
		if (pressed.kind !== "ask") throw new Error("not an ask");
		expect(await pressed.run()).toBe("Dropped j9.");
		expect(dropped).toEqual(["j9"]);
	});

	test("hint and press cannot disagree, for every row and for no row", () => {
		const { verb, ctx } = table();
		for (const { name, job } of rows) {
			const offered = verb.hint(job, ctx) !== undefined;
			const presses = verb.press(job, ctx);
			// Offered means it asks or acts; not offered means it says why or is somebody else's key.
			expect(offered, name).toBe(presses.kind === "ask" || presses.kind === "run" || presses.kind === "compose");
		}
		// An empty list still takes the key, and it is nobody's act.
		expect(verb.hint(undefined, ctx)).toBeUndefined();
		expect(verb.press(undefined, ctx)).toEqual({ kind: "none" });
	});
});
