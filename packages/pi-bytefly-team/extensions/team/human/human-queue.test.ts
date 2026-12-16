import { afterAll, describe, expect, test } from "bun:test";
import { readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { scratchDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { discardHuman, humanDirOf, pruneHuman, readHumanQueue, writeHumanMessage } from "./human-queue.ts";
import type { BusMessage } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

function message(id: string, at: number, text = "approve #42?"): BusMessage {
	return {
		id,
		from: "s-tom",
		fromLabel: "tom",
		to: "person",
		toLabel: "human queue",
		toRole: "person",
		kind: "ask",
		text,
		at,
	};
}

describe("the shared human queue", () => {
	test("writes one file per message and reads it back oldest arrival first", async () => {
		const teamDir = scratchDir(temps, "pi-human-queue-");
		await writeHumanMessage(teamDir, message("100-a", 100, "first"));
		await writeHumanMessage(teamDir, message("200-b", 200, "second"));
		expect(readdirSync(humanDirOf(teamDir)).sort()).toEqual(["100-a.json", "200-b.json"]);
		const entries = await readHumanQueue(teamDir);
		expect(entries.map((entry) => entry.message.id)).toEqual(["100-a", "200-b"]);
		expect(entries[0]?.message.toRole).toBe("person");
		expect(entries[0]?.message.to).toBe("person");
		expect(typeof entries[0]?.at).toBe("number");
	});

	test("skips a file this build cannot read rather than failing the queue", async () => {
		const teamDir = scratchDir(temps, "pi-human-queue-");
		await writeHumanMessage(teamDir, message("100-a", 100));
		const dir = humanDirOf(teamDir);
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "999-bad.json"), '{"id":"bad"}', "utf-8");
		expect((await readHumanQueue(teamDir)).map((entry) => entry.message.id)).toEqual(["100-a"]);
	});

	test("discard ends the named messages and leaves the others", async () => {
		const teamDir = scratchDir(temps, "pi-human-queue-");
		await writeHumanMessage(teamDir, message("100-a", 100));
		await writeHumanMessage(teamDir, message("200-b", 200));
		expect(await discardHuman(teamDir, ["100-a", "missing"])).toEqual(["100-a"]);
		expect((await readHumanQueue(teamDir)).map((entry) => entry.message.id)).toEqual(["200-b"]);
		expect(await discardHuman(teamDir, [])).toEqual([]);
	});

	test("prunes messages past the TTL and leaves fresh ones", async () => {
		const teamDir = scratchDir(temps, "pi-human-queue-");
		await writeHumanMessage(teamDir, message("100-old", 100));
		await writeHumanMessage(teamDir, message("900-fresh", 900));
		expect(await pruneHuman(teamDir, 1_000, 500)).toBe(1);
		expect((await readHumanQueue(teamDir)).map((entry) => entry.message.id)).toEqual(["900-fresh"]);
	});
});
