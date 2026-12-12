/**
 * Ending an ask nobody can answer.
 *
 * A reply is a file in the asker's inbox, so a copy held by a session the bus has pruned can never
 * be answered — that is the debt `OWED:` names as `peer gone`, and this is the door that ends it.
 *
 * The first case is the refusal, and it is written before any removal is believed: an ask this
 * session did not send moves nothing, and "nothing" is checked against the directory, not against
 * a return value. That is the only branch of this verb with a victim.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { scratchDir } from "../../../../../test/helpers/env.ts";
import {
	busToolSession as session,
	joinBusSession as joins,
} from "../../../../../test/helpers/fixtures/session-bus-tool.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** Every file on the bus with its bytes: the disk a refusal must leave exactly as it found it. */
function snapshot(dir: string): string[] {
	return readdirSync(dir, { recursive: true, encoding: "utf-8" })
		.filter((entry) => entry !== "")
		.sort()
		.map((entry) => {
			const path = join(dir, entry);
			try {
				return `${entry}:${readFileSync(path, "utf-8").length}`;
			} catch {
				// A directory read as a file is a name only, which is still a fact about the disk.
				return `${entry}:dir`;
			}
		});
}

describe("withdrawing an ask", () => {
	/** Two sessions on one bus, joined, so a send has a recipient with a record. */
	async function pair(dir: string) {
		const sender = session(dir, "/repo/a", "s1", "sender");
		const peer = session(dir, "/repo/b", "s2", "peer");
		await joins(sender);
		await joins(peer);
		return { sender, peer };
	}

	test("refuses an ask this session did not send, and moves nothing on the disk", async () => {
		const dir = scratchDir(temps, "pi-withdraw-");
		const { sender, peer } = await pair(dir);
		const sent = await sender.bus.send({ to: "peer", text: "does v2 land tonight?", kind: "ask", key: "k1" });
		const before = snapshot(dir);
		// `peer` is the recipient, not the asker: an ask is the sender's to withdraw, and a peer that
		// could end one would be ending evidence of a question it still owes an answer to.
		await expect(peer.bus.withdraw(sent.messageId)).rejects.toThrow(/not sent by this session/);
		expect(snapshot(dir)).toEqual(before);
		await sender.bus.stop();
		await peer.bus.stop();
	});

	test("leaves a live peer's copy where it is, and names the peer", async () => {
		const dir = scratchDir(temps, "pi-withdraw-");
		const { sender, peer } = await pair(dir);
		const sent = await sender.bus.send({ to: "peer", text: "does v2 land tonight?", kind: "ask", key: "k1" });
		const result = await sender.bus.withdraw(sent.messageId);
		expect(result.discarded).toEqual([]);
		expect(result.kept).toEqual([{ id: sent.messageId, reason: "held", holder: "peer" }]);
		// The peer can still read the question, which is the whole promise of this branch.
		expect((await peer.bus.peek()).mail.map((message) => message.text)).toContain("does v2 land tonight?");
		await sender.bus.stop();
		await peer.bus.stop();
	});

	test("takes the copy no live record can read", async () => {
		const dir = scratchDir(temps, "pi-withdraw-");
		const { sender, peer } = await pair(dir);
		const sent = await sender.bus.send({ to: "peer", text: "does v2 land tonight?", kind: "ask", key: "k1" });
		// The peer leaves: its row goes, so no reader is left behind the copy — the state `OWED:` reads
		// as `peer gone`, and the one this door may take.
		await peer.bus.stop();
		const result = await sender.bus.withdraw(sent.messageId);
		expect(result.discarded).toEqual([sent.messageId]);
		expect(result.kept).toEqual([]);
		// A second withdraw has nothing to take: the copy is gone rather than counted twice.
		await expect(sender.bus.withdraw(sent.messageId)).rejects.toThrow(/is on this bus/);
		await sender.bus.stop();
	});
});
