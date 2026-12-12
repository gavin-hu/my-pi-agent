import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { memorySuite, type MemorySuite } from "../../../../test/helpers/fixtures/memory.ts";

let suite: MemorySuite;

beforeEach(() => {
	suite = memorySuite();
});

afterEach(() => {
	suite.dispose();
});

describe("memory command", () => {
	test("/memory prints recall's listing outside the TUI", async () => {
		suite.write("global", "- one\n");
		await suite.start();
		await suite.command().handler("", { ...suite.ctx, mode: "print" });
		const last = suite.notices.at(-1) ?? "";
		expect(last).toContain("Memory");
		expect(last).toContain("one");
	});

	test("bare /memory opens the picker in the TUI", async () => {
		suite.write("global", "- one\n");
		await suite.start();
		await suite.command().handler("", suite.ctx);
		expect(suite.ctx.customCalls).toHaveLength(1);
	});

	test("an argument is refused instead of opening the screen", async () => {
		await suite.start();
		await suite.command().handler("list", suite.ctx);
		expect(suite.ctx.notices.at(-1).message).toContain("takes no arguments");
		expect(suite.ctx.notices.at(-1).kind).toBe("warning");
		expect(suite.ctx.customCalls).toHaveLength(0);
	});

	test("a hand edit is in the listing with no reload", async () => {
		suite.write("global", "- before\n");
		await suite.start();
		suite.write("global", "- after the session started\n");
		await suite.command().handler("", { ...suite.ctx, mode: "print" });
		expect(suite.notices.at(-1) ?? "").toContain("after the session started");
	});

	test("a store that will not re-read is reported beside the listing", async () => {
		suite.write("global", `- ${"x".repeat(600)}\n`);
		await suite.start();
		await suite.command().handler("", { ...suite.ctx, mode: "print" });
		expect(suite.notices.slice(-2).join("\n")).toContain("characters");
	});

	test("an unreadable project is named, never counted as empty", async () => {
		suite.write("project", "- repo note\n");
		suite.setTrusted(false);
		await suite.start();
		await suite.command().handler("", { ...suite.ctx, mode: "print" });
		const last = suite.notices.at(-1) ?? "";
		expect(last).toContain("unavailable for an untrusted project");
		expect(last).not.toContain("repo note");
	});
});
