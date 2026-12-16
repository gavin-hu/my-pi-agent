/**
 * The write gate as one table: what a session holding each lane may do.
 *
 * The capability is the card's lane, not the session's mode, so every case here is a card and a
 * call and nothing else — no board on disk, no `tool_call` handler, no plan mode. What the handler
 * adds (the seat's reason first, the stand-down while planning, the cache) is
 * `extension.test.ts`'s half; this is the rule itself.
 *
 * The refusals are asserted as sentences rather than fragments, because they are a surface: each
 * names the card, the lane, and the one door out, and a narrower assertion would pass while the
 * route went missing.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { PLAN_MODE_ENTRY_TYPE } from "@gavin-hu/pi-bytefly/lib/host/mode-state.ts";
import { GIT_TOOL, JOB_TOOL, WATCH_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { promiseEvidence } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { cardFile, guardedBoard } from "../../../../test/helpers/board.ts";
import { actorOf } from "./card/session.ts";
import { removeBusRecord, writeJoinedRecord } from "../../../../test/helpers/bus.ts";
import { tempDir, withEnv } from "../../../../test/helpers/env.ts";
import { boardCard } from "../../../../test/helpers/fixtures/board-cards.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { gateRefusal } from "./write-gate.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** A worktree for the paths to resolve against; nothing has to exist inside it. */
const ROOT = temps.track(tempDir("pi-write-gate-"));

/** A contract, so a card can be past its planning and still owe the lead's approval. */
const CONTRACT = { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" };

/** A plan-lane card, unapproved: the state plan mode leaves when it hands write access back. */
function planned(overrides: Partial<Card> = {}): Card {
	return boardCard("928", { lane: "plan", paths: ["extensions/team/write-gate.ts"], ...overrides });
}

/** The same card with its contract signed, so only the move is missing. */
function signedPlan(overrides: Partial<Card> = {}): Card {
	const approved = { by: "gavin", at: 1, evidence: promiseEvidence({ contract: CONTRACT }) };
	return planned({ contract: { ...CONTRACT, approved }, ...overrides });
}

/** An execute card that names its paths. */
function inExecute(overrides: Partial<Card> = {}): Card {
	return planned({ lane: "execute", ...overrides });
}

/** The gate with a pinning subagent probe, as the board's handler supplies it. */
function gate(
	held: readonly Card[],
	tool: string,
	input: unknown,
	probe: (input: unknown) => string | undefined = pin,
	leashed = false,
) {
	return gateRefusal(held, { tool, input }, { root: ROOT, pinSubagent: probe, leashed });
}

/** A probe that honours the pin, the way a `subagent` tool that declares the parameter does: it answers nothing. */
function pin(input: unknown): undefined {
	if (typeof input === "object" && input !== null) (input as Record<string, unknown>).readOnly = true;
}

describe("a session with no card in flight", () => {
	test("writes freely, and a finished card is not a leash", () => {
		expect(gate([], "write", { path: "anywhere.ts" })).toBeUndefined();
		expect(gate([], "bash", { command: "bun run check" })).toBeUndefined();
		expect(gate([boardCard("7", { lane: "done" })], "edit", { path: "anywhere.ts" })).toBeUndefined();
	});

	test("is judged by nothing else: readers and the board's own verbs pass", () => {
		const held = [planned()];
		expect(gate(held, "read", { path: "lib/record/board/card.ts" })).toBeUndefined();
		expect(gate(held, "grep", { pattern: "lane" })).toBeUndefined();
		expect(gate(held, "board", { action: "resume", card: "928" })).toBeUndefined();
		expect(gate(held, "session", { action: "claim", paths: "a.ts" })).toBeUndefined();
		expect(gate(held, "todo", { items: [] })).toBeUndefined();
	});
});

describe("a team member holding nothing", () => {
	/** The gate as a member's turn supplies it: on the team, and owed the write that gives it a card. */
	const member = (tool: string, input: unknown) => gate([], tool, input, pin, true);

	test("refuses the work, and names the two verbs and the way off the round", () => {
		// The state a hide used to speak for (#1173). Nothing is removed now, so this sentence is the
		// whole of the narrow — and it has to name an opening, or the member is stuck.
		expect(member("write", { path: "anywhere.ts" })).toBe(
			"board: no card of yours is open; a file write needs the card in execute. `card take <id>` then `card resume <id>` opens the work. Or `/team leave` to work without the round.",
		);
		expect(member("edit", { path: "anywhere.ts" })).toContain("no card of yours is open");
		expect(member("bash", { command: "bun run check" })).toContain("no card of yours is open");
	});

	test("still passes the board's own verbs and the git readers, and is refused every shell", () => {
		// No grammar admits a read-only one any more: the `git` tool is the reader, and the lane has no
		// say over its readers because they write nothing. Its writers are the lane's business.
		expect(member("bash", { command: "git log -1" })).toContain("no card of yours is open");
		expect(member("read", { path: "lib/record/board/card.ts" })).toBeUndefined();
		expect(member("todo", { items: [] })).toBeUndefined();
		expect(member(GIT_TOOL, { action: "log" })).toBeUndefined();
		expect(member(GIT_TOOL, { action: "commit", message: "x", paths: ["a.ts"] })).toContain(
			"no card of yours is open; a git write needs the card in execute.",
		);
	});

	test("pins a delegated child rather than refusing it", () => {
		const call: Record<string, unknown> = { prompt: "look" };
		expect(member("subagent", call)).toBeUndefined();
		expect(call.readOnly).toBe(true);
	});

	test("a seat and a solo board are owed nothing, because neither can take the card", () => {
		// The seat is a licence (`seatTakes` refuses it a card); a board with no bus is somebody's list.
		expect(gate([], "write", { path: "anywhere.ts" }, pin, false)).toBeUndefined();
		expect(gate([], "bash", { command: "bun run check" }, pin, false)).toBeUndefined();
	});
});

describe("a card on its way to execute", () => {
	test("refuses a file write, and names the contract and the move", () => {
		expect(gate([planned()], "write", { path: "extensions/team/write-gate.ts" })).toBe(
			"board: #928 is in plan; a file write needs the card in execute. Record it with `contract`. Approval clears it. Or `card release 928` to work without it.",
		);
	});

	test("offers only the move once the contract is signed", () => {
		expect(gate([signedPlan()], "edit", { path: "extensions/team/write-gate.ts" })).toBe(
			"board: #928 is in plan; a file write needs the card in execute. `card resume 928` clears it. Or `card release 928` to work without it.",
		);
	});

	test("judges a blocked card by what its contract still owes", () => {
		const blocked = planned({ lane: "blocked", waiting: { why: "a ruling", by: "billing-core", at: 1 } });
		expect(gate([blocked], "write", { path: "a.ts" })).toContain(
			"board: #928 is in blocked; a file write needs the card in execute.",
		);
		expect(gate([blocked], "write", { path: "a.ts" })).toContain("Resume it, then record it with `contract`.");
	});

	test("refuses every shell, because no grammar admits a read-only one", () => {
		expect(gate([planned()], "bash", { command: "bun test" })).toBe(
			"board: #928 is in plan; a shell command needs the card in execute. Record it with `contract`. Approval clears it. Or `card release 928` to work without it.",
		);
		expect(gate([signedPlan()], "bash", { command: "bun test" })).toContain("`card resume 928` clears it");
		expect(gate([planned()], "bash", { command: "git log -1" })).toContain("Record it with `contract`.");
		expect(gate([planned()], "bash", { command: "" })).toContain("a shell command needs the card in execute");
		expect(gate([planned()], "powershell", { command: "Get-ChildItem" })).toContain(
			"board: #928 is in plan; a PowerShell command needs the card in execute.",
		);
	});

	test("passes the git readers, refuses the git writers, and refuses the shell either way", () => {
		// The tool holds both halves, so the lane reads its verb: the ten readers write nothing and pass,
		// and the six writers are refused in the words this gate hands a shell. The shell the tool replaced
		// is refused whatever it says, and no call is rewritten because nothing rewrites one.
		expect(gate([planned()], GIT_TOOL, { action: "log" })).toBeUndefined();
		expect(gate([planned()], GIT_TOOL, { action: "status" })).toBeUndefined();
		for (const action of ["commit", "restore", "switch", "branch", "fetch", "push"]) {
			expect(gate([planned()], GIT_TOOL, { action, paths: ["a.ts"] }), action).toContain(
				"board: #928 is in plan; a git write needs the card in execute.",
			);
		}
		const call = { command: "git log --oneline -3" };
		expect(gate([planned()], "bash", call)).toContain("a shell command needs the card in execute");
		expect(call.command).toBe("git log --oneline -3");
	});
});

describe("a session holding more than one card", () => {
	/** A second card beside the first, so a case can hand the gate the batch a raised cap allows. */
	const pair = (second: Partial<Card> = {}): Card[] => [planned(), planned({ id: "929", ...second })];

	test("names both, and says the door rather than one card's route", () => {
		expect(gate(pair(), "write", { path: "extensions/team/write-gate.ts" })).toBe(
			"board: #928 and #929 are in plan; a file write needs the card in execute. Resume the one you are working with `card resume <id>`; a card nobody approved needs `contract` first. Or `card release <id>` for the card you are not working.",
		);
	});

	test("names each lane when the cards disagree", () => {
		const blocked = planned({ id: "929", lane: "blocked", waiting: { why: "a ruling", by: "billing-core", at: 1 } });
		expect(gate([planned(), blocked], "write", { path: "a.ts" })).toContain(
			"board: #928 is in plan and #929 is in blocked;",
		);
	});

	test("offers only the move when every card's contract is signed", () => {
		expect(gate([signedPlan(), signedPlan({ id: "929" })], "write", { path: "a.ts" })).toContain(
			"`card resume <id>`. Or `card release <id>` for the card you are not working.",
		);
	});

	test("names the cards in the order the board read them, choosing none of them", () => {
		expect(gate([planned({ id: "929" }), planned()], "write", { path: "a.ts" })).toContain(
			"board: #929 and #928 are in plan;",
		);
	});

	test("names the whole batch, and says the door rather than one card's route", () => {
		const refused = gate(pair(), "bash", { command: "git log -1" });
		expect(refused).toContain("a shell command needs the card in execute");
		expect(refused).toContain("#928 and #929 are in plan");
	});

	test("names both for a delegated child that cannot be pinned", () => {
		const refused = gate(pair(), "subagent", {}, () => "that tool cannot be pinned read-only.");
		expect(refused).toBe(
			"board: #928 and #929 are in plan; that tool cannot be pinned read-only. Resume the one you are working with `card resume <id>`; a card nobody approved needs `contract` first. Or `card release <id>` for the card you are not working.",
		);
	});

	test("names both for a tool that runs what it is told", () => {
		expect(gate(pair(), JOB_TOOL, { action: "start" })).toContain(
			"board: #928 and #929 are in plan; a background command needs the card in execute.",
		);
	});
});

describe("an execute card is the boundary", () => {
	test("allows the git writers as well as the readers, so the lane costs the tool nothing", () => {
		// The positive half of the split: a card in execute is not narrowed to the readers.
		for (const action of ["commit", "restore", "switch", "branch", "fetch", "push"]) {
			expect(gate([inExecute()], GIT_TOOL, { action, paths: ["extensions/team/a.ts"] }), action).toBeUndefined();
		}
		expect(gate([inExecute()], GIT_TOOL, { action: "log" })).toBeUndefined();
	});
	test("allows a write to the very file a hint names, which is the ordinary card", () => {
		const card = inExecute({ paths: ["extensions/team/schema.ts"] });
		expect(gate([card], "write", { path: "extensions/team/schema.ts" })).toBeUndefined();
		expect(gate([card], "edit", { path: join(ROOT, "extensions/team/schema.ts") })).toBeUndefined();
		// The hint is inclusive, so the same card's other files are still refused.
		expect(gate([card], "write", { path: "extensions/team/write-gate.ts" })).toContain("is outside them");
	});

	test("a directory hint covers what is written under it", () => {
		const held = [inExecute({ paths: ["extensions/team"] })];
		expect(gate(held, "write", { path: "extensions/team/write-gate.ts" })).toBeUndefined();
		expect(gate(held, "write", { path: "lib/policy.ts" })).toBe(
			"board: #928 in execute names `extensions/team`; lib/policy.ts is outside them — `card edit 928 paths [...]` adds it.",
		);
	});

	test("a card that names no paths refuses the write, and asks for them", () => {
		const held = [inExecute({ paths: [] })];
		expect(gate(held, "write", { path: "lib/record/board/card.ts" })).toBe(
			"board: #928 in execute names no paths, so every write is outside it — `card edit 928 paths [...]` names the boundary.",
		);
		// The worktree's edge is still the first answer, because no hint the author can add reaches past it.
		expect(gate(held, "write", { path: "../elsewhere.ts" })).toBe(
			"board: ../elsewhere.ts is outside the worktree, so no card's paths can name it.",
		);
	});

	test("names the whole set when no card in it drew a boundary", () => {
		const batch = [inExecute({ paths: [] }), inExecute({ id: "929", paths: [] })];
		expect(gate(batch, "write", { path: "a.ts" })).toBe(
			"board: #928 and #929 are in execute and name no paths, so every write is outside them — `card edit <id> paths [...]` names each boundary.",
		);
	});

	test("an unscoped card refuses the write even a sibling's boundary would admit", () => {
		// The gate cannot tell which card a call means, so a sibling's hint is no licence: the whole set is
		// refused until the empty card names its own boundary (#1360).
		const mixed = [inExecute({ paths: [] }), inExecute({ id: "929", paths: ["extensions/team"] })];
		expect(gate(mixed, "write", { path: "extensions/team/schema.ts" })).toBe(
			"board: #928 in execute names no paths, so every write is outside it — `card edit 928 paths [...]` names the boundary.",
		);
		expect(gate(mixed, "write", { path: "lib/policy.ts" })).toContain("#928 in execute names no paths");
	});

	test("two scoped cards each admit a write, so the rule is some and not all", () => {
		const pair = [inExecute({ paths: ["extensions/team"] }), inExecute({ id: "929", paths: ["lib/policy.ts"] })];
		expect(gate(pair, "write", { path: "extensions/team/schema.ts" })).toBeUndefined();
		expect(gate(pair, "write", { path: "lib/policy.ts" })).toBeUndefined();
		expect(gate(pair, "write", { path: "docs/tools-and-commands.md" })).toContain("in execute names `extensions/team`");
	});

	test("refuses a path outside the worktree, where no hint can reach", () => {
		expect(gate([inExecute()], "write", { path: "../elsewhere.ts" })).toBe(
			"board: ../elsewhere.ts is outside the worktree, so no card's paths can name it.",
		);
		expect(isAbsolute("../elsewhere.ts")).toBe(false);
	});

	test("leaves the shell to the lane, because its effect is not decidable", () => {
		expect(gate([inExecute()], "bash", { command: "bun test extensions/board" })).toBeUndefined();
		expect(gate([inExecute()], "powershell", { command: "Get-ChildItem" })).toBeUndefined();
	});
});

describe("a delegated child", () => {
	test("is pinned read-only while the card is outside execute", () => {
		const call = { prompt: "read the file" };
		expect(gate([planned()], "subagent", call)).toBeUndefined();
		expect((call as Record<string, unknown>).readOnly).toBe(true);
	});

	test("is refused when the tool cannot be pinned, and the lane names the way out", () => {
		const refused = gate(
			[planned()],
			"subagent",
			{},
			() =>
				'the registered "subagent" tool does not support read-only delegation; explore with the structured tools instead.',
		);
		expect(refused).toBe(
			'board: #928 is in plan; the registered "subagent" tool does not support read-only delegation; explore with the structured tools instead. Record it with `contract`. Approval clears it. Or `card release 928` to work without it.',
		);
	});

	test("is free to write under an execute card", () => {
		const call = { prompt: "change the file" };
		expect(gate([inExecute()], "subagent", call)).toBeUndefined();
		expect((call as Record<string, unknown>).readOnly).toBeUndefined();
	});
});

describe("a tool that runs what it is told", () => {
	test("refuses the actions that run a command, and allows the reads and the cleanups", () => {
		const held = [planned()];
		// Named here rather than read off `ACTION_JUDGED`: the record is the decision this case exists to
		// hold, so a reclassification that made `start` a read has to redden here before it can pass a walk.
		for (const action of ["start", "send"]) {
			expect(gate(held, JOB_TOOL, { action })).toContain("a background command needs the card in execute");
		}
		expect(gate(held, WATCH_TOOL, { action: "add" })).toContain("a watcher needs the card in execute");
		for (const action of ["list", "status", "logs", "wait", "kill", "clear"]) {
			expect(gate(held, JOB_TOOL, { action })).toBeUndefined();
		}
		for (const action of ["list", "status", "matches", "logs", "stop", "clear"]) {
			expect(gate(held, WATCH_TOOL, { action })).toBeUndefined();
		}
	});

	test("fails closed on a call it cannot classify", () => {
		// A missing action is not bookkeeping, and neither is a verb the record never names: the lane
		// has the answer, and the tool's own schema refuses the call a moment later.
		expect(gate([planned()], JOB_TOOL, {})).toContain("a background command needs the card in execute");
		expect(gate([planned()], WATCH_TOOL, { action: 7 })).toContain("a watcher needs the card in execute");
		expect(gate([planned()], JOB_TOOL, { action: "explode" })).toContain(
			"a background command needs the card in execute",
		);
	});

	test("is allowed under an execute card, where the work is", () => {
		for (const action of ["start", "send"]) expect(gate([inExecute()], JOB_TOOL, { action })).toBeUndefined();
		expect(gate([inExecute()], WATCH_TOOL, { action: "add" })).toBeUndefined();
	});
});

/** The board's factory enabled, as the host loads it. */
const ENABLED = { [ENV_DISABLED_EXTENSIONS]: "" };

/** The shared factory fixture, with this suite's temp tracker, so its directories are cleaned up. */
const boardAt = (options: { seat?: boolean; claim?: boolean; bus?: boolean; branch?: unknown[] } = {}) =>
	guardedBoard({ track: temps.track, ...options });

function relane(next: Awaited<ReturnType<typeof boardAt>>): void {
	const file = cardFile(next.harness.agentDir, next.card.id);
	const record = JSON.parse(readFileSync(file, "utf8")) as Card;
	const contract = record.contract ?? { goal: "", acceptance: "", scopeOut: "" };
	const evidence = promiseEvidence({ contract, planPath: record.planPath });
	record.contract = { ...contract, approved: { by: "the person", at: 1, person: true, evidence } };
	writeFileSync(file, JSON.stringify(record));
}

describe("the handler the model meets", () => {
	test("refuses a write for a card still in plan, and allows it once the card is in execute", async () => {
		await withEnv(ENABLED, async () => {
			const next = await boardAt();
			const refused = await next.call("write", { path: "extensions/team/write-gate.ts" });
			expect(refused?.block).toBe(true);
			expect(refused?.reason).toContain(`#${next.card.id} is in plan`);

			relane(next);
			// The board call is what tells the gate the set moved: one scan per turn, cleared by a
			// call that writes cards — including this read, which costs one scan rather than a stale lane.
			expect(await next.call("card", { action: "list" })).toBeUndefined();
			expect(await next.call("write", { path: "extensions/team/write-gate.ts" })).toBeUndefined();
			expect((await next.call("write", { path: "lib/policy.ts" }))?.block).toBe(true);
		});
	});

	test("reads the lanes once, so a move it has not been told about is the next turn's answer", async () => {
		await withEnv(ENABLED, async () => {
			const next = await boardAt();
			expect((await next.call("write", { path: "a.ts" }))?.block).toBe(true);
			relane(next);
			// The same turn, after a move nobody reported: the cached lane still refuses. Cheap, and a
			// stale allow is the failure this cache must never make.
			expect((await next.call("write", { path: "extensions/team/write-gate.ts" }))?.block).toBe(true);
		});
	});

	test("lets a released card go, because the session holds nothing", async () => {
		await withEnv(ENABLED, async () => {
			const next = await boardAt();
			const store = await next.harness.runtime.store(next.harness.cwd);
			const me = actorOf(await next.harness.runtime.who(next.harness.ctx, next.harness.cwd));
			await store.mutate(next.card.id, { kind: "release" }, me, next.harness.now);
			expect(await next.call("write", { path: "a.ts" })).toBeUndefined();
		});
	});

	test("stands down while plan mode will say it first, so one call gets one sentence", async () => {
		await withEnv(ENABLED, async () => {
			const planning = await boardAt({
				branch: [{ type: "custom", customType: PLAN_MODE_ENTRY_TYPE, data: { enabled: true } }],
			});
			expect(await planning.call("write", { path: "extensions/team/write-gate.ts" })).toBeUndefined();
		});
	});

	test("refuses a member holding nothing the two verbs, and the door off the round", async () => {
		await withEnv(ENABLED, async () => {
			// The state a hide used to speak for (#1173): on the team, and owed a card. The tool is still
			// offered; this is the sentence that replaces the removal.
			const next = await boardAt({ claim: false });
			writeJoinedRecord(await next.harness.runtime.busDir(next.harness.cwd), {
				id: next.harness.ctx.sessionManager.getSessionId(),
				label: "member",
				lastSeen: next.harness.now,
			});
			const refused = await next.call("write", { path: "extensions/team/write-gate.ts" });
			expect(refused?.block).toBe(true);
			expect(refused?.reason).toContain("no card of yours is open");
			expect(refused?.reason).toContain("card take <id>");
			expect(refused?.reason).toContain("/team leave");
		});
	});

	test("re-reads membership after a mid-turn join, leashing the next write", async () => {
		await withEnv(ENABLED, async () => {
			const next = await boardAt({ claim: false, bus: true });
			// Off the team, the write caches a non-member and passes.
			expect(await next.call("write", { path: "extensions/team/write-gate.ts" })).toBeUndefined();
			// The join lands through a moving call, whose guard clears the membership cache.
			expect(await next.call("team", { action: "join" })).toBeUndefined();
			writeJoinedRecord(await next.harness.runtime.busDir(next.harness.cwd), {
				id: next.harness.ctx.sessionManager.getSessionId(),
				label: "member",
				lastSeen: next.harness.now,
			});
			const refused = await next.call("write", { path: "extensions/team/write-gate.ts" });
			expect(refused?.block).toBe(true);
			expect(refused?.reason).toContain("no card of yours is open");
		});
	});

	test("re-reads membership after a mid-turn leave, releasing the next write", async () => {
		await withEnv(ENABLED, async () => {
			const next = await boardAt({ claim: false, bus: true });
			const file = writeJoinedRecord(await next.harness.runtime.busDir(next.harness.cwd), {
				id: next.harness.ctx.sessionManager.getSessionId(),
				label: "member",
				lastSeen: next.harness.now,
			});
			// On the team, the write caches a member and is refused.
			expect((await next.call("write", { path: "extensions/team/write-gate.ts" }))?.block).toBe(true);
			// The leave lands through a moving call, whose guard clears the membership cache.
			expect(await next.call("team", { action: "leave" })).toBeUndefined();
			removeBusRecord(file);
			expect(await next.call("write", { path: "extensions/team/write-gate.ts" })).toBeUndefined();
		});
	});

	test("refuses a seated session nothing: the seat is a licence and holds no card", async () => {
		await withEnv(ENABLED, async () => {
			// A seat holds no card (`seatTakes`), which is the state this asserts: everything a member
			// would be refused runs here, because the coordinator has to run the build it lands.
			const seated = await boardAt({ seat: true, claim: false });
			expect(await seated.call("write", { path: "extensions/team/write-gate.ts" })).toBeUndefined();
			expect(await seated.call("bash", { command: "bun run check" })).toBeUndefined();
		});
	});
});
