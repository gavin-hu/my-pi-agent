/**
 * Re-filing a parked role ask, including a retarget from a session inbox the old target left behind.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { busPaths } from "../session/layout.ts";
import { refileParkedAsk } from "./role-ask.ts";

const MESSAGE = {
	id: "m1",
	from: "s-asker",
	fromLabel: "asker",
	to: "role:reviewer",
	toLabel: "vacant (Unheld)",
	toRole: "reviewer",
	kind: "ask",
	text: "please review",
	at: 1,
};

describe("refileParkedAsk", () => {
	let dir = "";

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-role-ask-"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	test("moves a parked role ask into the chosen session inbox", async () => {
		const paths = busPaths(dir);
		mkdirSync(dirname(paths.messageOf("role:reviewer", "m1")), { recursive: true });
		writeFileSync(paths.messageOf("role:reviewer", "m1"), JSON.stringify(MESSAGE));
		expect(
			await refileParkedAsk({
				dir,
				role: "reviewer",
				messageId: "m1",
				target: "s-new",
				targetLabel: "new",
			}),
		).toBe(true);
		expect(existsSync(paths.messageOf("role:reviewer", "m1"))).toBe(false);
		expect(JSON.parse(readFileSync(paths.messageOf("s-new", "m1"), "utf-8"))).toMatchObject({
			id: "m1",
			to: "s-new",
			toLabel: "new",
		});
	});

	test("reads the old target inbox when the parked file is already gone", async () => {
		const paths = busPaths(dir);
		mkdirSync(dirname(paths.messageOf("s-old", "m1")), { recursive: true });
		writeFileSync(paths.messageOf("s-old", "m1"), JSON.stringify({ ...MESSAGE, to: "s-old", toLabel: "old" }));
		expect(
			await refileParkedAsk({
				dir,
				role: "reviewer",
				messageId: "m1",
				target: "s-new",
				targetLabel: "new",
				fromTarget: "s-old",
			}),
		).toBe(true);
		expect(existsSync(paths.messageOf("s-old", "m1"))).toBe(false);
		expect(JSON.parse(readFileSync(paths.messageOf("s-new", "m1"), "utf-8"))).toMatchObject({
			id: "m1",
			to: "s-new",
		});
	});

	test("answers false when neither inbox holds the message", async () => {
		expect(
			await refileParkedAsk({
				dir,
				role: "reviewer",
				messageId: "missing",
				target: "s-new",
				targetLabel: "new",
				fromTarget: "s-old",
			}),
		).toBe(false);
	});
});
