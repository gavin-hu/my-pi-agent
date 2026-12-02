/**
 * The tool envelope, and the moment it is derived (#1151).
 *
 * The rule itself is #1133's: a team member holding no card in `execute` keeps the readers, and one
 * holding a card keeps a peer's tools. What these cases pin is *when* the answer is asked. The
 * derivation used to run only on hooks that precede a call, so after `card move … lane: execute` the
 * next call was dispatched against the pre-move set and answered "tool not found" — and the call
 * that would have re-derived it was the one the missing tool could not make. A card write is
 * therefore its own re-derivation point.
 *
 * The second half is a failure's direction: a read that raised is not "holds no card", because the
 * narrow is the half that costs the work — the same rule the write gate states, where a board that
 * cannot be read gates nothing.
 *
 * The last describe is #1156's: the narrowing itself does not survive the process that made it, so
 * the names it hid ride a branch entry and the next process adopts them. A `/reload` restores the
 * set the last turn declared — narrow — and a fresh registry that only gives back what it hid returns
 * nothing, which leaves a card in `execute` without the shell that lane exists for.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ENV_DISABLED_EXTENSIONS } from "../../lib/host/env.ts";
import { actorOf } from "../../lib/workflow/session.ts";
import { boardHarness } from "../../test/helpers/board.ts";
import { advance } from "../../test/helpers/board-flow.ts";
import { writeJoinedRecord } from "../../test/helpers/bus.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { tempDir, withEnv } from "../../test/helpers/env.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { named } from "../../test/helpers/team-names.ts";
import board from "./index.ts";
import { ENVELOPE_ENTRY_TYPE } from "./envelope-entry.ts";
import { envelopeLine } from "./envelope-line.ts";
import { createToolSetNarrowings, type Narrowing } from "../../lib/host/tool-set.ts";
import { createLeadRuntime, LEAD_ALLOWED_TOOLS, type LeadDeps, type WorkAnswer } from "./runtime.ts";
import { shortId } from "../../lib/session/who.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_000_000;
const LABEL = "team-lead";

/** The tools a worker starts with: the ones a mode narrows, and the ones it leaves. */
const WORKER_TOOLS = ["read", "grep", "find", "ls", "bash", "write", "edit", "todo", "question"];

/** Run every handler the factory registered for one event, as the host runs them. */
async function fire(
	fake: ReturnType<typeof createFakePi>,
	event: string,
	payload: unknown,
	ctx: unknown,
): Promise<void> {
	for (const handler of fake.handlers.get(event) ?? []) await handler(payload, ctx);
}

/** What the host reports when a card write finishes: the verb, in the result's details. */
function cardDone(action: string) {
	return {
		type: "tool_execution_end",
		toolCallId: "call-1",
		toolName: "card",
		isError: false,
		result: { details: { action } },
	};
}

describe("the envelope a card write re-derives", () => {
	/** A joined member over a real store, with the factory's own hooks. No card yet. */
	async function member() {
		const harness = boardHarness({ track: temps.track, active: WORKER_TOOLS, now: NOW });
		// A loaded bus, so the membership the envelope stands on can answer.
		harness.fake.pi.registerTool({ name: "session" });
		writeJoinedRecord(await harness.runtime.busDir(harness.cwd), {
			id: harness.ctx.sessionManager.getSessionId(),
			label: LABEL,
			lastSeen: NOW,
			details: named(LABEL),
		});
		board(harness.fake.pi, { session: harness.runtime });
		const store = await harness.runtime.store(harness.cwd);
		const me = actorOf(await harness.runtime.who(harness.ctx, harness.cwd));
		return { harness, store, me, active: () => harness.fake.pi.getActiveTools() };
	}

	test("a card moved into `execute` widens the set before the next call, with no new turn", async () => {
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "" }, async () => {
			const { harness, store, me, active } = await member();
			// The turn a session holds nothing in: the readers, and no shell.
			await fire(harness.fake, "before_agent_start", {}, harness.ctx);
			expect(active()).not.toContain("bash");

			// The card crosses into `execute` the way the tool writes it, and the call's own end is the
			// only thing that runs between that write and the next request the model sees.
			const card = await store.create({ title: "A card in flight", paths: ["extensions/board"] }, me, NOW);
			const planDir = await harness.runtime.planDir(harness.cwd);
			mkdirSync(planDir, { recursive: true });
			const planPath = join(planDir, `${card.id}.md`);
			writeFileSync(planPath, "# Plan\n");
			await advance(store, card.id, "execute", { owner: me, planPath }, NOW);
			await fire(harness.fake, "tool_execution_end", cardDone("move"), harness.ctx);

			// The call this card exists for: the worktree is opened with a shell the session is offered.
			expect(active()).toContain("bash");
			expect(active()).toContain("write");
			expect(active()).toContain("edit");
		});
	});

	test("a card leaving `execute` narrows the same way, so the envelope follows the card", async () => {
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "" }, async () => {
			const { harness, store, me, active } = await member();
			const card = await store.create({ title: "A card in flight", paths: ["extensions/board"] }, me, NOW);
			const planDir = await harness.runtime.planDir(harness.cwd);
			mkdirSync(planDir, { recursive: true });
			const planPath = join(planDir, `${card.id}.md`);
			writeFileSync(planPath, "# Plan\n");
			await advance(store, card.id, "execute", { owner: me, planPath }, NOW);
			await fire(harness.fake, "tool_execution_end", cardDone("move"), harness.ctx);
			expect(active()).toContain("bash");

			// The card goes back to the pool, and the tools go with it — off the write, not off a turn.
			await store.mutate(card.id, { kind: "release" }, me, NOW);
			await fire(harness.fake, "tool_execution_end", cardDone("release"), harness.ctx);

			expect(active()).not.toContain("bash");
			expect(active()).not.toContain("write");
		});
	});

	test("a plan mode engaged beside it keeps its own hides, and only its leave gives them back", async () => {
		// Bugs (a) and (b) on #1154, from the door that used to cause them: a member planning a card has
		// both modes engaged, so one leave must not widen past the other.
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "" }, async () => {
			const { harness, store, me, active } = await member();
			const narrowings = createToolSetNarrowings(harness.fake.pi);
			const plan: Narrowing = {
				owner: "plan",
				policy: { isAllowed: (name) => ["read", "grep", "find", "ls", "todo", "board", "card"].includes(name) },
				tools: ["plan"],
			};
			narrowings.engage(plan);
			await fire(harness.fake, "before_agent_start", {}, harness.ctx);
			expect(active()).not.toContain("bash");

			// Plan mode leaves with the envelope still on: the shell stays hidden (bug (a) had it back).
			narrowings.disengage("plan");
			expect(active()).not.toContain("bash");

			// The card reaches `execute`, so the envelope's own answer changes and it stands aside — and
			// nothing hides the shell any more (bug (b) had it hidden past this point).
			const card = await store.create({ title: "A card in flight", paths: ["extensions/board"] }, me, NOW);
			const planDir = await harness.runtime.planDir(harness.cwd);
			mkdirSync(planDir, { recursive: true });
			const planPath = join(planDir, `${card.id}.md`);
			writeFileSync(planPath, "# Plan\n");
			await advance(store, card.id, "execute", { owner: me, planPath }, NOW);
			await fire(harness.fake, "tool_execution_end", cardDone("move"), harness.ctx);

			expect(active()).toContain("bash");
		});
	});
});

/** One runtime over seams a case names: the store is a temp directory, the card read is the answer. */
function runtimeWith(work: LeadDeps["work"], options: { active?: string[]; branch?: unknown[] } = {}) {
	const dir = temps.track(tempDir("pi-envelope-"));
	const fake = createFakePi({ active: options.active ?? ["read", "bash", "write", "edit"] });
	const deps: LeadDeps = {
		board: async () => ({ dir, lockDir: join(dir, "presence") }),
		holder: async () => ({ id: "s-one" }),
		rows: async () => [],
		notify: async () => undefined,
		onTeam: async () => true,
		work,
		now: () => NOW,
	};
	return {
		fake,
		ctx: fakeCtx({ sessionId: "s-one", branch: options.branch ?? [] }).ctx,
		runtime: createLeadRuntime(fake.pi, deps),
	};
}

/** The entry the runtime writes: a custom entry carrying the names the envelope hid. */
function entry(hidden: string[]) {
	return { type: "custom", customType: ENVELOPE_ENTRY_TYPE, data: { hidden } };
}

describe("what would widen the set", () => {
	test("names the card this session should move, from the read that decided", async () => {
		const { ctx, runtime } = runtimeWith(async () => ({ holding: false, widen: { kind: "move", id: "1157" } }));
		await runtime.reconcile(ctx);
		expect(runtime.narrowed()).toEqual({ kind: "move", id: "1157" });
	});

	test("prints a peer's owner as the word the roster carries, not the id it records", async () => {
		const owner = "01a23616-427d-7280-8aba-b63f79c32164";
		const { ctx, runtime } = runtimeWith(async () => ({
			holding: false,
			widen: { kind: "release", id: "1152", owner },
		}));
		await runtime.reconcile(ctx);
		expect(runtime.narrowed()).toEqual({ kind: "release", id: "1152", owner: shortId(owner) });
	});

	test("keeps the last answer when the read raises, because no answer is no change", async () => {
		let next: () => Promise<WorkAnswer> = async () => ({ holding: false, widen: { kind: "take" } });
		const { ctx, runtime } = runtimeWith(() => next());
		await runtime.reconcile(ctx);
		next = async () => {
			throw new Error("the bus is gone");
		};
		await runtime.reconcile(ctx);
		expect(runtime.narrowed()).toEqual({ kind: "take" });
	});

	test("is nothing while the set is wide", async () => {
		const { ctx, runtime } = runtimeWith(async () => ({ holding: true }));
		await runtime.reconcile(ctx);
		expect(runtime.narrowed()).toBeUndefined();
	});

	test("hides exactly the policy's refusals, so the line explains every missing verb", async () => {
		// The classes the seat's grants do not cover, the three it denies by name, and a name the table
		// has never heard of: every one of them is `Tool <name> not found` while the set is narrowed, and
		// every one of them comes back from the same write the line names.
		const names = [
			"read",
			"bash",
			"powershell",
			"job",
			"watch",
			"write",
			"edit",
			"worktree",
			"subagent",
			"send_wechat",
			"memory",
			"code_review",
			"board",
			"card",
			"session",
			"mystery",
		];
		const { fake, ctx, runtime } = runtimeWith(async () => ({ holding: false }), { active: names });
		await runtime.reconcile(ctx);
		const kept = fake.pi.getActiveTools();
		for (const name of names) expect([name, kept.includes(name)]).toEqual([name, LEAD_ALLOWED_TOOLS.includes(name)]);
		// The one `tree` verb the policy judges rather than hides, and the mode's own reader.
		expect(kept).toContain("subagent");
		expect(kept).toContain("plan");
	});
});

describe("a card read that fails", () => {
	test("leaves the set where it was, because a read that raised is not a session holding nothing", async () => {
		const { fake, ctx, runtime } = runtimeWith(async () => {
			throw new Error("the bus is gone");
		});
		await runtime.reconcile(ctx);

		// The narrow is the half that costs the work: a worker whose card nobody could read keeps its
		// shell. `plan` is a tool only the filter activates, so its absence is the filter not running.
		expect(fake.pi.getActiveTools()).toContain("bash");
		expect(fake.pi.getActiveTools()).toContain("write");
		expect(fake.pi.getActiveTools()).not.toContain("plan");
	});

	test("narrows when the same seam answers that no card is held, so the case is about the failure", async () => {
		const { fake, ctx, runtime } = runtimeWith(async () => ({ holding: false }));
		await runtime.reconcile(ctx);

		expect(fake.pi.getActiveTools()).not.toContain("bash");
		expect(fake.pi.getActiveTools()).not.toContain("write");
		expect(fake.pi.getActiveTools()).toContain("plan");
	});
});

describe("the memory a process does not take with it", () => {
	test("a reload that restores a narrow set widens from the branch's entry", async () => {
		// The state #1156 left a session in: the host replayed the set the last turn declared, and the
		// process that narrowed it is gone. The entry is the only memory left, and the card is held.
		const { fake, ctx, runtime } = runtimeWith(async () => ({ holding: true }), {
			active: ["read", "grep"],
			branch: [entry(["bash", "write", "edit"])],
		});
		await runtime.reconcile(ctx);

		expect(fake.pi.getActiveTools()).toContain("bash");
		expect(fake.pi.getActiveTools()).toContain("write");
		// The lane the card is in owes no write, so the line says nothing rather than naming one.
		expect(runtime.narrowed()).toBeUndefined();
	});

	test("with no entry it widens nothing, and the line names the host's door", async () => {
		// The memory is genuinely gone: nothing can be given back, so the session is told the one door
		// that adds a tool no extension remembers hiding rather than being left with a silent miss.
		const { fake, ctx, runtime } = runtimeWith(async () => ({ holding: true }), { active: ["read", "grep"] });
		await runtime.reconcile(ctx);

		expect(fake.pi.getActiveTools()).toEqual(["read", "grep"]);
		expect(runtime.narrowed()).toEqual({ kind: "tools" });
		expect(envelopeLine(runtime.narrowed() ?? { kind: "take" })).toContain("`/tools`");
	});

	test("the process that narrows writes what it hid, and the next one adopts it", async () => {
		// Process A: a member holding no `execute` card, which hides the shell and writes the list down.
		const first = runtimeWith(async () => ({ holding: false }));
		await first.runtime.reconcile(first.ctx);
		const written = first.fake.appended.filter((one) => one.customType === ENVELOPE_ENTRY_TYPE);
		expect(written).toHaveLength(1);
		expect((written[0]?.data as { hidden: string[] }).hidden).toEqual(expect.arrayContaining(["bash", "write"]));

		// Process B: the host replays the narrow set, and takes the memory off the branch.
		const second = runtimeWith(async () => ({ holding: true }), {
			active: first.fake.pi.getActiveTools(),
			branch: first.fake.entries,
		});
		await second.runtime.reconcile(second.ctx);

		expect(second.fake.pi.getActiveTools()).toContain("bash");
		expect(second.fake.pi.getActiveTools()).toContain("write");
	});

	test("another owner's restore does not take the memory with it", async () => {
		// `plan`'s restore calls `reset`, which replaces the registry's whole hidden list. The entry is
		// the source that survives it, so a session narrowed with nothing remembered adopts again — and
		// the widening still works when the card reaches `execute`.
		let held = false;
		const { fake, ctx, runtime } = runtimeWith(async () => ({ holding: held }), {
			active: ["read", "grep"],
			branch: [entry(["bash", "write", "edit"])],
		});
		await runtime.reconcile(ctx);
		createToolSetNarrowings(fake.pi).reset();
		await runtime.reconcile(ctx);

		held = true;
		await runtime.reconcile(ctx);
		expect(fake.pi.getActiveTools()).toContain("bash");
	});
});
