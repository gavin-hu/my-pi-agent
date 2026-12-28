import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { PENDING_COLLECT_CHANNEL, PENDING_SETTLE_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import type { PendingBurst } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { CODE_REVIEW_ENTRY, type ReviewLedgerEntry } from "../comment/ledger.ts";
import type { ReviewComment } from "../comment/types.ts";
import { createPageHolder } from "../page/holder.ts";
import { reviewDoor } from "./review.ts";

const COMMENT: ReviewComment = {
	id: "c1",
	rel: "a.ts",
	line: 12,
	side: "new",
	body: "this branch is never read",
	state: "sent",
	at: 5,
};

function sendEntry(id: string, comment: ReviewComment = COMMENT): unknown {
	const entry: ReviewLedgerEntry = { kind: "send", id, comments: [comment], at: comment.at };
	return { type: "custom", customType: CODE_REVIEW_ENTRY, data: entry };
}

interface FakeDoor {
	pi: ExtensionAPI;
	fire(event: "session_start" | "session_tree", ctx: ExtensionContext): Promise<void>;
	collect(): PendingBurst[];
	settle(ids: readonly string[]): void;
	appended(): ReadonlyArray<{ customType: string; data: unknown }>;
	tool(): ToolCall;
}

interface ToolCall {
	execute(
		toolCallId: string,
		params: { action: string },
		signal: undefined,
		onUpdate: (update: unknown) => void,
		ctx: ExtensionContext,
	): Promise<{ content: Array<{ text?: string }>; details?: { list?: ReviewComment[] }; isError?: boolean }>;
}

function fakeDoor(branch: () => readonly unknown[]): FakeDoor {
	const handlers = new Map<string, Array<(event: unknown, ctx: ExtensionContext) => unknown>>();
	const listeners = new Map<string, Array<(data: unknown) => void>>();
	const appended: Array<{ customType: string; data: unknown }> = [];
	let registered: ToolCall | undefined;
	const events = {
		emit: (name: string, data: unknown) => {
			for (const listener of listeners.get(name) ?? []) listener(data);
		},
		on: (name: string, listener: (data: unknown) => void) => {
			listeners.set(name, [...(listeners.get(name) ?? []), listener]);
			return () => {
				listeners.set(
					name,
					(listeners.get(name) ?? []).filter((candidate) => candidate !== listener),
				);
			};
		},
	};
	const pi = {
		registerTool: (tool: unknown) => {
			registered = tool as ToolCall;
		},
		registerCommand: () => undefined,
		on: (name: string, handler: (event: unknown, ctx: ExtensionContext) => unknown) => {
			handlers.set(name, [...(handlers.get(name) ?? []), handler]);
		},
		appendEntry: (customType: string, data?: unknown) => {
			appended.push({ customType, data });
		},
		exec: async () => ({ stdout: "", stderr: "", code: 1, killed: false, truncated: false }),
		events,
	} as unknown as ExtensionAPI;
	const ctx = {
		cwd: "",
		sessionManager: { getSessionId: () => "s1", getBranch: () => branch() },
		ui: { notify: () => undefined },
	} as unknown as ExtensionContext;
	return {
		pi,
		async fire(event, context) {
			for (const handler of handlers.get(event) ?? []) await handler({}, context);
		},
		collect() {
			const bursts: PendingBurst[] = [];
			events.emit(PENDING_COLLECT_CHANNEL, { add: (next: readonly PendingBurst[]) => bursts.push(...next) });
			return bursts;
		},
		settle(ids) {
			events.emit(PENDING_SETTLE_CHANNEL, { source: "code-review", ids, woke: true });
		},
		appended: () => appended,
		tool() {
			if (registered === undefined) throw new Error("code_review was not registered");
			return registered;
		},
	};
}

describe("the review door's seam", () => {
	test("answers no part until the session has a review context", async () => {
		const pages = createPageHolder();
		const door = fakeDoor(() => []);
		reviewDoor(door.pi, {}, pages);

		expect(pages.review()?.read()).toBeUndefined();
		expect(await pages.review()?.ready()).toBeUndefined();
	});
});

describe("the review door's branch ledger", () => {
	let dir = "";

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-review-door-"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	test("restores a sent review on session start and settles it on the branch", async () => {
		let branch: readonly unknown[] = [sendEntry("review-1")];
		const door = fakeDoor(() => branch);
		reviewDoor(door.pi, { repo: { fromGit: false } }, createPageHolder());
		const ctx = {
			cwd: dir,
			sessionManager: { getSessionId: () => "s1", getBranch: () => branch },
			ui: { notify: () => undefined },
		} as unknown as ExtensionContext;

		await door.fire("session_start", ctx);
		const bursts = door.collect();
		expect(bursts.map((burst) => [burst.source, burst.ids, burst.count])).toEqual([["code-review", ["review-1"], 1]]);

		const read = await door.tool().execute("call-1", { action: "comments" }, undefined, () => undefined, ctx);
		expect(read.isError).not.toBe(true);
		expect(read.details?.list?.map((comment) => comment.rel)).toEqual(["a.ts"]);

		branch = [
			...branch,
			{ type: "custom", customType: CODE_REVIEW_ENTRY, data: { kind: "settle", ids: ["review-1"] } },
		];
		door.settle(["review-1"]);
		expect(door.appended().at(-1)).toEqual({
			customType: CODE_REVIEW_ENTRY,
			data: { kind: "settle", ids: ["review-1"] },
		});
		expect(door.collect()).toEqual([]);
	});

	test("keeps an unsettled send owed after a resume and follows a tree jump", async () => {
		let branch: readonly unknown[] = [sendEntry("review-1")];
		const door = fakeDoor(() => branch);
		reviewDoor(door.pi, { repo: { fromGit: false } }, createPageHolder());
		const ctx = {
			cwd: dir,
			sessionManager: { getSessionId: () => "s1", getBranch: () => branch },
			ui: { notify: () => undefined },
		} as unknown as ExtensionContext;

		await door.fire("session_start", ctx);
		expect(door.collect().map((burst) => burst.ids)).toEqual([["review-1"]]);

		// A tree jump to a branch before the send drops it; a jump that keeps a different send reports that one.
		const other = sendEntry("review-2", { ...COMMENT, id: "c2", body: "from the other branch" });
		branch = [other];
		await door.fire("session_tree", ctx);
		const bursts = door.collect();
		expect(bursts.map((burst) => burst.ids)).toEqual([["review-2"]]);
		expect(bursts[0]?.rows[0]?.detail).toContain("from the other branch");
	});
});
