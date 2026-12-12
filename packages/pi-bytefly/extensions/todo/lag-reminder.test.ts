/**
 * The lag reminder at the settle boundary: the one continuation it forces, and every
 * call that must not force one.
 *
 * A suite of its own because these cases drive the whole extension — `todo(pi)` and the
 * host's events — where `runtime.test.ts` drives the runtime they share, and because the
 * settle boundary is where the tracker rule is proved rather than only its classifier.
 */

import { describe, expect, test } from "bun:test";
import todo, { TODO_NUDGE_CONTEXT_TYPE } from "./index.ts";
import { IDLE_LIST_MUTATIONS, TODO_NUDGE_MARKER } from "./nudge.ts";
import { TOOL_NAME } from "./tools.ts";
import type { Todo } from "./types.ts";
import { emit, emitFirst, makeFakePi } from "../../../../test/helpers/fakes.ts";
import { fakeCtx } from "../../../../test/helpers/context.ts";
import { otherMessage } from "../../../../test/helpers/entries.ts";
import { nudgeMessage, resultEntry } from "../../../../test/helpers/fixtures/todo.ts";

const pending = (content: string): Todo => ({ content, status: "pending" });
const completed = (content: string): Todo => ({ content, status: "completed" });

describe("lag reminder integration", () => {
	async function started(branch: unknown[] = []) {
		const { pi, handlers, tools } = makeFakePi();
		todo(pi);
		const { ctx } = fakeCtx({ mode: "print", branch });
		await emit(pi, "session_start", { reason: "startup" }, ctx);
		return { pi, handlers, tools, ctx };
	}

	const settle = { type: "agent_before_settle", outcome: "completed", entries: [] } as const;
	const work = { type: "tool_execution_end", toolName: "edit" } as const;
	/** A finished `subagent` call, whose result carries the mode the child ran in. */
	const child = (details: { readOnly: boolean }) => ({
		type: "tool_execution_end",
		toolName: "subagent",
		result: { details },
	});

	test("injects one reminder when work happened without a todo update", async () => {
		const { pi, ctx } = await started([resultEntry([pending("one")])]);
		await emit(pi, "tool_execution_end", work, ctx);

		const result = await emitFirst(pi, "agent_before_settle", settle, ctx);
		expect(result.continue).toBe(true);
		expect(result.entries).toHaveLength(1);
		expect(result.entries[0].type).toBe("custom_message");
		expect(result.entries[0].customType).toBe(TODO_NUDGE_CONTEXT_TYPE);
		expect(result.entries[0].display).toBe(false);
		expect(result.entries[0].content).toContain(TODO_NUDGE_MARKER);
	});

	test("does not remind without work, for read-only work, or for a failed tool call", async () => {
		const cases: Array<{ name: string; event?: unknown; branch?: unknown[] }> = [
			{ name: "no work" },
			{ name: "read-only", event: { type: "tool_execution_end", toolName: "read" } },
			{ name: "failed", event: { type: "tool_execution_end", toolName: "edit", isError: true } },
		];
		for (const { name, event, branch = [resultEntry([pending("one")])] } of cases) {
			const { pi, ctx } = await started(branch);
			if (event) await emit(pi, "tool_execution_end", event, ctx);
			expect(await emitFirst(pi, "agent_before_settle", settle, ctx), name).toBeUndefined();
		}
	});

	test("appends the reminder to boundary entries another handler proposed", async () => {
		const { pi, ctx } = await started([resultEntry([pending("one")])]);
		await emit(pi, "tool_execution_end", work, ctx);
		const prior = { type: "custom", customType: "other-ext", data: {} };
		const result = await emitFirst(pi, "agent_before_settle", { ...settle, entries: [prior] }, ctx);
		expect(result.continue).toBe(true);
		expect(result.entries).toEqual([
			prior,
			expect.objectContaining({ type: "custom_message", customType: TODO_NUDGE_CONTEXT_TYPE }),
		]);
	});

	test("does not remind for a single edit, whether the list is empty or closed", async () => {
		const completedRun = await started([resultEntry([completed("done")])]);
		await emit(completedRun.pi, "tool_execution_end", work, completedRun.ctx);
		expect(await emitFirst(completedRun.pi, "agent_before_settle", settle, completedRun.ctx)).toBeUndefined();

		const emptyRun = await started();
		await emit(emptyRun.pi, "tool_execution_end", work, emptyRun.ctx);
		expect(await emitFirst(emptyRun.pi, "agent_before_settle", settle, emptyRun.ctx)).toBeUndefined();
	});

	test("reminds when work carries on after the list was closed", async () => {
		// The shape the open-list rule cannot see: nothing is open, and the list is not
		// empty, so three writes used to ask for nothing while the rail read as synced.
		const { pi, ctx } = await started([resultEntry([completed("done")])]);
		for (let i = 0; i < IDLE_LIST_MUTATIONS; i++) await emit(pi, "tool_execution_end", work, ctx);

		const result = await emitFirst(pi, "agent_before_settle", settle, ctx);
		expect(result.continue).toBe(true);
		expect(result.entries[0].content).toContain("after the todo list was closed");
		expect(result.entries[0].content).not.toContain("unfinished items");
	});

	test("does not remind for a session tracker's call, though its hint says it may write", async () => {
		// plan and goal really do write — a plan file outside the checkout, session entries — so
		// their hint is `readOnlyHint: false` and the fall-through counted a planning turn as work.
		// The host supplies the hint; this double gives it the two trackers as that host would.
		const { pi, ctx } = await started([resultEntry([pending("one")])]);
		pi.allTools = [
			{ name: "plan", annotations: { readOnlyHint: false } },
			{ name: "goal", annotations: { readOnlyHint: false } },
		];
		for (const toolName of ["plan", "goal"]) {
			await emit(pi, "tool_execution_end", { type: "tool_execution_end", toolName }, ctx);
			expect(await emitFirst(pi, "agent_before_settle", settle, ctx), toolName).toBeUndefined();
		}
		// An edit in the same session still reminds, so the case cannot pass by silencing the rule.
		await emit(pi, "tool_execution_end", work, ctx);
		expect(await emitFirst(pi, "agent_before_settle", settle, ctx)).toBeDefined();
	});

	test("does not remind for a card write or a bus message, and does remind for a presented run", async () => {
		// The other half of the class: a card and the bus live in the agent directory too, so a take,
		// a note or a send says nothing about the checkout. A `card present` at the review gate is the
		// one card call that can have done work, because it runs the contract's command in the tree the
		// card names. It comes last because the reminder is capped at one per user turn, so an earlier
		// one would mask it.
		const { pi, ctx } = await started([resultEntry([pending("one")])]);
		pi.allTools = [
			{ name: "card", annotations: { readOnlyHint: false } },
			{ name: "team", annotations: { readOnlyHint: false } },
		];
		const call = (toolName: string, action: string, extra: Record<string, unknown> = {}) => ({
			type: "tool_execution_end",
			toolName,
			result: { details: { action, ...extra } },
		});
		await emit(pi, "tool_execution_end", call("card", "contract"), ctx);
		await emit(pi, "tool_execution_end", call("team", "send"), ctx);
		expect(await emitFirst(pi, "agent_before_settle", settle, ctx)).toBeUndefined();

		await emit(pi, "tool_execution_end", call("card", "present", { sign: "review" }), ctx);
		expect(await emitFirst(pi, "agent_before_settle", settle, ctx)).toBeDefined();
	});

	test("does not remind for a read-only child, and does remind for a writing one", async () => {
		// With an open item one mutating call is enough, so the read-only child is asked first: the
		// reminder is capped at one per user turn, and a writing child behind it would be masked.
		const open = await started([resultEntry([pending("one")])]);
		open.pi.allTools = [{ name: "subagent", annotations: { readOnlyHint: false } }];

		await emit(open.pi, "tool_execution_end", child({ readOnly: true }), open.ctx);
		expect(await emitFirst(open.pi, "agent_before_settle", settle, open.ctx)).toBeUndefined();

		await emit(open.pi, "tool_execution_end", child({ readOnly: false }), open.ctx);
		expect(await emitFirst(open.pi, "agent_before_settle", settle, open.ctx)).toBeDefined();
	});

	test("does not remind for a call that cannot change a checkout", async () => {
		// `memory`, `send_wechat`, `open_path` and `code_review` all declare
		// `readOnlyHint: false` — a note, a send, an app launch, a served page — so the hint alone
		// counted each as work on the tree. `code_review` is not a presented run: the `card present`
		// at the review gate runs the contract's command in a checkout, while this one serves a page.
		const { pi, ctx } = await started([resultEntry([pending("one")])]);
		const calls = ["memory", "send_wechat", "open_path", "code_review"];
		pi.allTools = calls.map((name) => ({ name, annotations: { readOnlyHint: false } }));
		for (const toolName of calls) {
			await emit(pi, "tool_execution_end", { type: "tool_execution_end", toolName }, ctx);
			// Asked after each one, so a regression names the call that caused it.
			expect(await emitFirst(pi, "agent_before_settle", settle, ctx), toolName).toBeUndefined();
		}

		// An edit in the same session still continues, so the case cannot pass by going quiet.
		await emit(pi, "tool_execution_end", work, ctx);
		expect(await emitFirst(pi, "agent_before_settle", settle, ctx)).toBeDefined();
	});

	test("does remind for a call that moves the checkout or starts a command, though it declares no hint", async () => {
		// The three surfaces the nudge used to miss by name: `worktree`, `job` and `watch` declare no
		// `readOnlyHint`, so a name list plus the hint counted them as nothing — a `worktree enter`
		// moving the checkout could not raise the reminder. Each call gets its own session, because the
		// reminder is capped at one per user turn.
		for (const toolName of ["worktree", "job", "watch"]) {
			const { pi, ctx } = await started([resultEntry([pending("one")])]);
			pi.allTools = [{ name: toolName }];
			await emit(pi, "tool_execution_end", { type: "tool_execution_end", toolName }, ctx);
			expect(await emitFirst(pi, "agent_before_settle", settle, ctx), toolName).toBeDefined();
		}
	});

	test("three read-only children with no list ask for nothing, and three writing children still ask", async () => {
		// The reported defect: three delegated explorations counted as three file writes, so the
		// empty-list rule asked for a list nobody had started. The writing run is the other half —
		// without it the case would pass by silencing the rule instead of correcting it.
		const reading = await started();
		reading.pi.allTools = [{ name: "subagent", annotations: { readOnlyHint: false } }];
		for (let i = 0; i < IDLE_LIST_MUTATIONS; i++) {
			await emit(reading.pi, "tool_execution_end", child({ readOnly: true }), reading.ctx);
		}
		expect(await emitFirst(reading.pi, "agent_before_settle", settle, reading.ctx)).toBeUndefined();

		const writing = await started();
		writing.pi.allTools = [{ name: "subagent", annotations: { readOnlyHint: false } }];
		for (let i = 0; i < IDLE_LIST_MUTATIONS; i++) {
			await emit(writing.pi, "tool_execution_end", child({ readOnly: false }), writing.ctx);
		}
		expect(await emitFirst(writing.pi, "agent_before_settle", settle, writing.ctx)).toBeDefined();
	});

	test("reminds after repeated work with no list", async () => {
		const { pi, ctx } = await started();
		for (let i = 0; i < IDLE_LIST_MUTATIONS; i++) await emit(pi, "tool_execution_end", work, ctx);

		const result = await emitFirst(pi, "agent_before_settle", settle, ctx);
		expect(result.continue).toBe(true);
		expect(result.entries[0].content).toContain("no todo list was recorded");
	});

	test("does not remind for repeated shell reads with no list", async () => {
		const { pi, ctx } = await started();
		for (let i = 0; i < IDLE_LIST_MUTATIONS; i++) {
			await emit(pi, "tool_execution_end", { type: "tool_execution_end", toolName: "bash" }, ctx);
		}

		expect(await emitFirst(pi, "agent_before_settle", settle, ctx)).toBeUndefined();
	});

	test("does not second-guess a list the model cleared this turn", async () => {
		const { pi, tools, ctx } = await started();
		await tools.get(TOOL_NAME).execute("call-1", { todos: [] }, undefined, undefined, ctx);
		for (let i = 0; i < IDLE_LIST_MUTATIONS; i++) await emit(pi, "tool_execution_end", work, ctx);

		expect(await emitFirst(pi, "agent_before_settle", settle, ctx)).toBeUndefined();
	});

	test("reminds at most once per user turn", async () => {
		const { pi, ctx } = await started([resultEntry([pending("one")])]);
		await emit(pi, "tool_execution_end", work, ctx);
		const first = await emitFirst(pi, "agent_before_settle", settle, ctx);
		const second = await emitFirst(pi, "agent_before_settle", settle, ctx);
		expect(first.continue).toBe(true);
		expect(second).toBeUndefined();
	});

	test("does not remind for an aborted or failed run", async () => {
		const { pi, ctx } = await started([resultEntry([pending("one")])]);
		await emit(pi, "tool_execution_end", work, ctx);
		const result = await emitFirst(pi, "agent_before_settle", { type: "agent_before_settle", outcome: "aborted" }, ctx);
		expect(result).toBeUndefined();
	});

	test("does not offer a continuation the host cannot run", async () => {
		// The host commits a boundary's proposed entries before it reads the preview
		// (`agent-session.js:1591` vs `1597`), so a reminder offered with no runnable
		// context left lands on the branch with nothing to read it and reports the
		// continuation as an error.
		const refused = await started([resultEntry([pending("one")])]);
		await emit(refused.pi, "tool_execution_end", work, refused.ctx);
		const unrunnable = { ...settle, context: { canContinue: false } };
		expect(await emitFirst(refused.pi, "agent_before_settle", unrunnable, refused.ctx)).toBeUndefined();

		// The other half, on its own session because the reminder is capped at one per
		// user turn: the same boundary with runnable context still reminds, so this case
		// cannot pass by the gate going quiet.
		const ran = await started([resultEntry([pending("one")])]);
		await emit(ran.pi, "tool_execution_end", work, ran.ctx);
		const runnable = { ...settle, context: { canContinue: true } };
		expect(await emitFirst(ran.pi, "agent_before_settle", runnable, ran.ctx)).toBeDefined();
	});

	test("a new user turn clears the lag window and expires the reminder", async () => {
		const { pi, ctx } = await started([resultEntry([pending("one")])]);
		await emit(pi, "tool_execution_end", work, ctx);
		await emitFirst(pi, "agent_before_settle", settle, ctx);
		await emit(pi, "before_agent_start", {}, ctx);
		const result = await emitFirst(pi, "agent_before_settle", settle, ctx);
		expect(result).toBeUndefined();
	});

	test("strips a stale reminder and keeps only the newest while active", async () => {
		const { pi, ctx } = await started([resultEntry([pending("one")])]);
		const stripped = await emitFirst(pi, "context", { messages: [nudgeMessage(), otherMessage()] }, ctx);
		expect(stripped.messages).toEqual([otherMessage()]);

		await emit(pi, "tool_execution_end", work, ctx);
		await emitFirst(pi, "agent_before_settle", settle, ctx);
		const newest = nudgeMessage("newest");
		const kept = await emitFirst(pi, "context", { messages: [nudgeMessage(), otherMessage(), newest] }, ctx);
		expect(kept.messages).toEqual([otherMessage(), newest]);
	});
});
