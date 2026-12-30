/**
 * The shared `ask` gate: one dialog, a no that holds for the turn, and a yes a person may make outlive it.
 *
 * The cases are about the three ways this tier could quietly become an `allow` — a remembered no, a
 * session-wide yes nobody gave, and a missing UI — so each is driven through the gate the caller builds
 * rather than through a copy of its rules.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Verdict } from "./mode-stack.ts";
import {
	allowedKeys,
	ASK_CHOICES,
	ASK_DENY_REPO_CHOICE,
	ASK_DENY_SESSION_CHOICE,
	ASK_ENTRY,
	ASK_ONCE_CHOICES,
	ASK_REPO_CHOICE,
	createAskGate,
	declinedReason,
	deniedKeys,
	unanswerableReason,
} from "./ask.ts";

/** A verdict the record put at `ask`, filed under a key. */
const askable = (key = "memory:add"): Verdict => ({
	tier: "ask",
	why: "`memory` writes this session's own state.",
	key,
});

/** The door's verdict: nobody has said what this tool is, so it carries no key. */
const doorVerdict: Verdict = { tier: "ask", why: "`mcp__search` declares itself read-only." };

/** A host that records the entries appended to it, and lets a case end the turn. */
function fakePi(): {
	pi: ExtensionAPI;
	entries: Array<{ customType: string; data: unknown }>;
	endTurn: () => Promise<void>;
} {
	const entries: Array<{ customType: string; data: unknown }> = [];
	let turnEnd: (() => unknown) | undefined;
	const pi = {
		appendEntry: (customType: string, data: unknown) => {
			entries.push({ customType, data });
		},
		on: (name: string, handler: () => unknown) => {
			if (name === "turn_end") turnEnd = handler;
			return () => undefined;
		},
	} as unknown as ExtensionAPI;
	return {
		pi,
		entries,
		endTurn: async () => {
			await turnEnd?.();
		},
	};
}

/** A context whose dialog answers with what the case says, and whose branch carries what it says. */
function answeringCtx(
	answer: string | undefined,
	options: { hasUI?: boolean; branch?: readonly unknown[] } = {},
): { ctx: ExtensionContext; asked: string[][] } {
	const asked: string[][] = [];
	const ctx = {
		hasUI: options.hasUI ?? true,
		ui: {
			select: async (_title: string, choices: string[]) => {
				asked.push(choices);
				return answer;
			},
		},
		sessionManager: { getBranch: () => options.branch ?? [] },
	} as unknown as ExtensionContext;
	return { ctx, asked };
}

describe("the ask gate", () => {
	test("passes every call the record answered itself", async () => {
		const { pi } = fakePi();
		const gate = createAskGate(pi);
		const { ctx, asked } = answeringCtx(ASK_CHOICES[2]);
		expect(await gate.allow(ctx, "read", { tier: "allow", why: "`read` reads." })).toBeUndefined();
		expect(await gate.allow(ctx, "write", { tier: "deny", why: '"write" is not read-only.' })).toBeUndefined();
		expect(asked, "neither tier is a question").toEqual([]);
	});

	test("runs the call when the human allows it for the turn, and asks once for the turn", async () => {
		const { pi, entries } = fakePi();
		const gate = createAskGate(pi);
		const { ctx, asked } = answeringCtx(ASK_CHOICES[0]);

		expect(await gate.allow(ctx, "memory add", askable())).toBeUndefined();
		// A second call of the same kind in the same turn is the answer already given.
		expect(await gate.allow(ctx, "memory add", askable())).toBeUndefined();
		expect(asked).toHaveLength(1);
		expect(asked[0]).toEqual([ASK_CHOICES[0], ASK_CHOICES[1], ASK_DENY_SESSION_CHOICE, ASK_CHOICES[2]]);
		// "This turn" is not a session answer, so nothing is written to the branch.
		expect(entries).toEqual([]);
	});

	test("refuses on a no, says not to retry, and does not ask twice in the turn", async () => {
		const { pi } = fakePi();
		const gate = createAskGate(pi);
		const { ctx, asked } = answeringCtx(ASK_CHOICES[2]);

		const first = await gate.allow(ctx, "memory add", askable());
		expect(first).toBe(declinedReason(askable().why));
		expect(first).toContain("Do not retry");
		expect(await gate.allow(ctx, "memory add", askable())).toBe(first);
		expect(asked).toHaveLength(1);
	});

	test("records a session-wide yes on the branch, and reads it back instead of asking again", async () => {
		const { pi, entries } = fakePi();
		const gate = createAskGate(pi);
		const { ctx } = answeringCtx(ASK_CHOICES[1]);

		expect(await gate.allow(ctx, "memory add", askable())).toBeUndefined();
		expect(entries).toEqual([{ customType: ASK_ENTRY, data: { key: "memory:add" } }]);

		// A `/resume` or a `/tree` rebuilds the answer from the entries of the line it landed on.
		const later = createAskGate(fakePi().pi);
		const branch = [{ type: "custom", customType: ASK_ENTRY, data: { key: "memory:add" } }];
		const { ctx: resumed, asked } = answeringCtx(ASK_CHOICES[2], { branch });
		expect(await later.allow(resumed, "memory add", askable())).toBeUndefined();
		expect(asked).toEqual([]);
	});

	test("keeps the configured entry name, so a plan-mode yes still replays", async () => {
		const { pi, entries } = fakePi();
		const gate = createAskGate(pi, { entry: "plan-mode-ask", title: (call) => `Planning: ${call}` });
		const { ctx } = answeringCtx(ASK_CHOICES[1]);
		expect(await gate.allow(ctx, "memory add", askable())).toBeUndefined();
		expect(entries).toEqual([{ customType: "plan-mode-ask", data: { key: "memory:add" } }]);
		const branch = [{ type: "custom", customType: "plan-mode-ask", data: { key: "memory:add" } }];
		const later = createAskGate(fakePi().pi, { entry: "plan-mode-ask" });
		const { ctx: resumed, asked } = answeringCtx(ASK_CHOICES[2], { branch });
		expect(await later.allow(resumed, "memory add", askable())).toBeUndefined();
		expect(asked).toEqual([]);
	});

	test("fails closed when there is no UI, and says which question went unanswered", async () => {
		const gate = createAskGate(fakePi().pi);
		const { ctx, asked } = answeringCtx(ASK_CHOICES[0], { hasUI: false });

		const refusal = await gate.allow(ctx, "memory add", askable());
		expect(refusal).toBe(unanswerableReason(askable().why));
		expect(refusal).toContain("Nobody could be asked");
		expect(asked).toEqual([]);
	});

	test("takes a dismissed dialog as a no", async () => {
		const gate = createAskGate(fakePi().pi);
		const { ctx } = answeringCtx(undefined);
		expect(await gate.allow(ctx, "memory add", askable())).toBe(declinedReason(askable().why));
	});

	test("records a session-wide deny on the branch and refuses without asking again", async () => {
		const { pi, entries } = fakePi();
		const gate = createAskGate(pi);
		const { ctx, asked } = answeringCtx(ASK_DENY_SESSION_CHOICE);
		const refusal = await gate.allow(ctx, "memory add", askable());
		expect(refusal).toBe(declinedReason(askable().why));
		expect(asked[0]).toEqual([ASK_CHOICES[0], ASK_CHOICES[1], ASK_DENY_SESSION_CHOICE, ASK_CHOICES[2]]);
		expect(entries).toEqual([{ customType: ASK_ENTRY, data: { key: "memory:add", decision: "deny" } }]);
		expect(await gate.allow(ctx, "memory add", askable())).toBe(refusal);
		expect(asked).toHaveLength(1);

		const later = createAskGate(fakePi().pi);
		const branch = [{ type: "custom", customType: ASK_ENTRY, data: { key: "memory:add", decision: "deny" } }];
		const { ctx: resumed, asked: resumedAsked } = answeringCtx(ASK_CHOICES[0], { branch });
		expect(await later.allow(resumed, "memory add", askable())).toBe(declinedReason(askable().why));
		expect(resumedAsked).toEqual([]);
	});

	test("offers a repository deny only with a selector and obeys its callback", async () => {
		const verdict: Verdict = {
			...askable(),
			selector: { effect: "package.run", program: "npx", package: "pkg", pinned: false },
		};
		const calls: string[] = [];
		const gate = createAskGate(fakePi().pi, {
			repository: {
				allow: () => true,
				deny: () => {
					calls.push("deny");
					return true;
				},
			},
		});
		const { ctx, asked } = answeringCtx(ASK_DENY_REPO_CHOICE);
		expect(await gate.allow(ctx, "npx pkg", verdict)).toBe(declinedReason(verdict.why));
		expect(calls).toEqual(["deny"]);
		expect(asked[0]).toEqual([
			ASK_CHOICES[0],
			ASK_CHOICES[1],
			ASK_REPO_CHOICE,
			ASK_DENY_SESSION_CHOICE,
			ASK_DENY_REPO_CHOICE,
			ASK_CHOICES[2],
		]);

		const noSelector = createAskGate(fakePi().pi, {
			repository: { allow: () => true, deny: () => true },
		});
		const { ctx: ctx2, asked: asked2 } = answeringCtx(ASK_CHOICES[2]);
		await noSelector.allow(ctx2, "memory add", askable());
		expect(asked2[0]).toEqual([ASK_CHOICES[0], ASK_CHOICES[1], ASK_DENY_SESSION_CHOICE, ASK_CHOICES[2]]);

		const refused = createAskGate(fakePi().pi, {
			repository: { allow: () => true, deny: () => false },
		});
		const { ctx: ctx3 } = answeringCtx(ASK_DENY_REPO_CHOICE);
		expect(await refused.allow(ctx3, "npx pkg", verdict)).toBe(declinedReason(verdict.why));
	});

	test("offers no session answer for a call nobody classified, and remembers nothing", async () => {
		const { pi, entries } = fakePi();
		const gate = createAskGate(pi);
		const { ctx, asked } = answeringCtx(ASK_ONCE_CHOICES[0]);

		expect(await gate.allow(ctx, "mcp__search", doorVerdict)).toBeUndefined();
		expect(asked[0]).toEqual([...ASK_ONCE_CHOICES]);
		expect(entries, "a hint is the server's word, not a name to file a yes under").toEqual([]);
	});

	test("forgets the turn when asked to, which is what a mode leaving does", async () => {
		const gate = createAskGate(fakePi().pi);
		const { ctx, asked } = answeringCtx(ASK_CHOICES[0]);

		await gate.allow(ctx, "memory add", askable());
		gate.clear();
		await gate.allow(ctx, "memory add", askable());
		expect(asked).toHaveLength(2);
	});

	test("drops an answer that arrives after the turn ends, and does not leak it into the next turn", async () => {
		let answer!: (value: string | undefined) => void;
		const pendingCtx = {
			hasUI: true,
			ui: {
				select: () =>
					new Promise<string | undefined>((resolve) => {
						answer = resolve;
					}),
			},
			sessionManager: { getBranch: () => [] },
		} as unknown as ExtensionContext;
		const { pi, endTurn } = fakePi();
		const gate = createAskGate(pi);
		const first = gate.allow(pendingCtx, "memory add", askable());
		await endTurn();
		answer(ASK_CHOICES[0]);
		expect(await first).toBe(declinedReason(askable().why));

		const { ctx, asked } = answeringCtx(ASK_CHOICES[2]);
		expect(await gate.allow(ctx, "memory add", askable())).toBe(declinedReason(askable().why));
		expect(asked).toHaveLength(1);
	});

	test("clears an in-flight dialog so the next turn asks its own", async () => {
		let answer!: (value: string | undefined) => void;
		const oldCtx = {
			hasUI: true,
			ui: {
				select: () =>
					new Promise<string | undefined>((resolve) => {
						answer = resolve;
					}),
			},
			sessionManager: { getBranch: () => [] },
		} as unknown as ExtensionContext;
		const { pi } = fakePi();
		const gate = createAskGate(pi);
		const old = gate.allow(oldCtx, "memory add", askable());
		gate.clear();
		const fresh = answeringCtx(ASK_CHOICES[0]);
		expect(await gate.allow(fresh.ctx, "memory add", askable())).toBeUndefined();
		expect(fresh.asked).toHaveLength(1);
		answer(ASK_CHOICES[0]);
		expect(await old).toBe(declinedReason(askable().why));
	});

	test("asks separately for concurrent calls whose verdict has no key", async () => {
		const gate = createAskGate(fakePi().pi);
		const first = answeringCtx(ASK_ONCE_CHOICES[0]);
		const second = answeringCtx(ASK_ONCE_CHOICES[0]);
		await Promise.all([
			gate.allow(first.ctx, "mcp__search", doorVerdict),
			gate.allow(second.ctx, "mcp__search", doorVerdict),
		]);
		expect(first.asked).toHaveLength(1);
		expect(second.asked).toHaveLength(1);
	});

	test("reads only its own entries off a branch, applying a later revocation", () => {
		const keys = allowedKeys([
			{ type: "custom", customType: ASK_ENTRY, data: { key: "git:fetch" } },
			{ type: "custom", customType: "plan-mode-state", data: { key: "not-ours" } },
			{ type: "custom", customType: ASK_ENTRY, data: {} },
			{ type: "message", data: { key: "not-a-record" } },
			{ type: "custom", customType: ASK_ENTRY, data: { key: "memory:add" } },
			{ type: "custom", customType: ASK_ENTRY, data: { key: "git:fetch", revoked: true } },
		]);
		expect([...keys]).toEqual(["memory:add"]);
		const reallowed = allowedKeys([
			{ type: "custom", customType: ASK_ENTRY, data: { key: "git:fetch" } },
			{ type: "custom", customType: ASK_ENTRY, data: { key: "git:fetch", revoked: true } },
			{ type: "custom", customType: ASK_ENTRY, data: { key: "git:fetch" } },
		]);
		expect([...reallowed]).toEqual(["git:fetch"]);
	});

	test("replays session allow and deny entries by order, and a revocation clears either", () => {
		const entries = [
			{ type: "custom", customType: ASK_ENTRY, data: { key: "a" } },
			{ type: "custom", customType: ASK_ENTRY, data: { key: "b" } },
			{ type: "custom", customType: ASK_ENTRY, data: { key: "b", decision: "deny" } },
			{ type: "custom", customType: ASK_ENTRY, data: { key: "c", decision: "deny" } },
			{ type: "custom", customType: ASK_ENTRY, data: { key: "c", revoked: true } },
			{ type: "custom", customType: ASK_ENTRY, data: { key: "a", revoked: true } },
		];
		expect([...allowedKeys(entries)]).toEqual([]);
		expect([...deniedKeys(entries)]).toEqual(["b"]);
	});
});
