/**
 * Delivery: what a session is told, and what it is not.
 *
 * One rule holds every case here: a job's outcome is addressed to the session that started it. A
 * replay names only that address's unacked jobs; a settle is a row for every subscriber and an
 * outcome only for the address; a peer's mark writes nothing; and a held job moves only by a claim,
 * which the daemon refuses while the owner still holds a lease.
 *
 * The daemon, its temp store and the socket client are `job-daemon.ts`'s, split from `server.test.ts`
 * so each suite states one capability.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { jobFacts } from "../../../../../test/helpers/fixtures/job.ts";
import {
	asRecord,
	createDaemonFixture,
	eventOf,
	okReply,
	refusalSentence,
	seedSettled,
} from "../../../../../test/helpers/fixtures/job-daemon.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { PROTOCOL_VERSION } from "../protocol.ts";

const temps = makeTempTracker();
const fixture = createDaemonFixture(temps);
const harness = fixture.harness;
afterEach(async () => {
	await fixture.closeAll();
	temps.flush();
});

describe("job delivery", () => {
	test("a replay names only the jobs addressed to the subscribing session", async () => {
		const h = await harness();
		const theirs = await seedSettled(h.store, { sessionId: "session-b" });

		const a = await h.client();
		a.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-a" });
		await a.next();
		const empty = eventOf(await a.next());
		expect(empty.event === "replay" && empty.jobs).toEqual([]);

		const b = await h.client();
		b.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-b" });
		await b.next();
		const owned = eventOf(await b.next());
		expect(owned.event === "replay" && owned.jobs.map((job) => job.id)).toEqual([theirs]);
	});

	test("a settle is a row for every subscriber and an outcome only for its address", async () => {
		const h = await harness();
		const owner = await h.client();
		owner.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-a" });
		await owner.next();
		await owner.next();
		const peer = await h.client();
		peer.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-b" });
		await peer.next();
		await peer.next();

		owner.send({ v: PROTOCOL_VERSION, seq: 2, op: "start", command: "sleep 99" });
		okReply(await owner.next());

		h.children[0]?.close(0);
		expect(eventOf(await owner.next()).event).toBe("row");
		expect(eventOf(await owner.next()).event).toBe("outcome");
		// The peer caches the row; had an outcome been pushed too, it would arrive first.
		expect(eventOf(await peer.next()).event).toBe("row");
		peer.send({ v: PROTOCOL_VERSION, seq: 2, op: "list" });
		expect(okReply(await peer.next())).toHaveLength(1);
	});

	test("a markReported for a peer's job writes nothing", async () => {
		const h = await harness();
		const theirs = await seedSettled(h.store, { sessionId: "session-b" });
		const client = await h.client();
		client.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-a" });
		await client.next();
		await client.next();
		client.send({ v: PROTOCOL_VERSION, seq: 2, op: "markReported", ids: [theirs] });
		expect(okReply(await client.next())).toEqual({ reported: 0 });
		expect((await h.store.read(theirs))?.acked).toBe(false);
	});

	test("a claim is refused while its session still holds a lease", async () => {
		const h = await harness();
		const settled = await seedSettled(h.store);
		const owner = await h.client();
		owner.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-a" });
		await owner.next();
		await owner.next();
		const claimant = await h.client();
		claimant.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-b" });
		await claimant.next();
		await claimant.next();
		claimant.send({ v: PROTOCOL_VERSION, seq: 2, op: "claim", id: settled });
		expect(refusalSentence(await claimant.next())).toContain("still here");
		expect((await h.store.read(settled))?.owner).toBe("session-a");
	});

	test("a claim moves a held job to the asker, and its outcome is the reply", async () => {
		const h = await harness();
		const settled = await seedSettled(h.store);
		const claimant = await h.client();
		claimant.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-b" });
		await claimant.next();
		await claimant.next();
		claimant.send({ v: PROTOCOL_VERSION, seq: 2, op: "claim", id: settled });
		expect(asRecord(okReply(await claimant.next())).job).toMatchObject({
			id: settled,
			sessionId: "session-b",
			seen: true,
			held: false,
		});
		// The reply was the delivery, so the store acknowledged it and the next replay is empty.
		expect((await h.store.read(settled))?.acked).toBe(true);
		claimant.send({ v: PROTOCOL_VERSION, seq: 3, op: "subscribe", sessionId: "session-b" });
		await claimant.next();
		const replay = eventOf(await claimant.next());
		expect(replay.event === "replay" && replay.jobs).toEqual([]);
	});

	test("a claim of a running job from a session that is gone moves the address, with no outcome yet", async () => {
		const h = await harness();
		const running = await h.store.reserve();
		await h.store.writeMeta(jobFacts({ id: running, sessionId: "session-gone" }));
		const claimant = await h.client();
		claimant.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-b" });
		await claimant.next();
		await claimant.next();
		claimant.send({ v: PROTOCOL_VERSION, seq: 2, op: "claim", id: running });
		expect(asRecord(okReply(await claimant.next())).job).toMatchObject({
			id: running,
			sessionId: "session-b",
			status: "running",
			seen: false,
		});
	});
});
