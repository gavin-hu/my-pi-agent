/**
 * The parked role ask's move: the original identity and reply path survive, and the parked copy goes.
 */

import { existsSync } from "node:fs";
import { afterAll, describe, expect, test } from "bun:test";
import { readJsonAs, writeJsonAtomic } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { busPaths } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import { isBusMessage } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { refileParkedAsk } from "./role-ask.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_000_000;

function parkedAsk(id = "m-role") {
	return {
		id,
		from: "s-asker",
		fromLabel: "asker",
		to: "role:reviewer",
		toLabel: "vacant (Unheld)",
		toRole: "reviewer",
		kind: "ask" as const,
		text: `asking <${id}>`,
		key: "ask-key",
		replyTo: "earlier",
		about: "#13",
		paths: ["src/api"],
		at: NOW - 1_000,
	};
}

describe("refileParkedAsk", () => {
	test("moves the ask to the chosen inbox with id, key, sender and reply fields intact", async () => {
		const dir = temps.track(tempDir("role-ask-"));
		const paths = busPaths(dir);
		const original = parkedAsk();
		await writeJsonAtomic(paths.messageOf("role:reviewer", original.id), original);
		expect(
			await refileParkedAsk({
				dir,
				role: "reviewer",
				messageId: original.id,
				target: "s-two",
				targetLabel: "two",
			}),
		).toBe(true);
		expect(existsSync(paths.messageOf("role:reviewer", original.id))).toBe(false);
		expect(existsSync(paths.messageOf("s-two", original.id))).toBe(true);
		const moved = readJsonAs(paths.messageOf("s-two", original.id), isBusMessage);
		expect(moved).toMatchObject({
			id: original.id,
			from: original.from,
			fromLabel: original.fromLabel,
			to: "s-two",
			toLabel: "two",
			kind: "ask",
			key: "ask-key",
			replyTo: "earlier",
			about: "#13",
			paths: ["src/api"],
		});
	});

	test("answers false when the parked file is already gone and writes no second copy", async () => {
		const dir = temps.track(tempDir("role-ask-"));
		expect(
			await refileParkedAsk({
				dir,
				role: "reviewer",
				messageId: "missing",
				target: "s-two",
				targetLabel: "two",
			}),
		).toBe(false);
		expect(existsSync(busPaths(dir).messageOf("s-two", "missing"))).toBe(false);
	});
});
