/**
 * The round's tool list: both `card` and `team` belong to team mode, and neither is offered outside a
 * git repository or in solo. Plan mode stays authoritative; a join activates immediately and a leave
 * reconciles on success.
 */

import { describe, expect, test } from "bun:test";
import { markBusLoaded } from "../session/client.ts";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { RosterSession } from "../session/roster.ts";
import type { TeamWindow } from "../member/window.ts";
import { registerMember } from "../member/register.ts";
import { onTeam, type JoinSession } from "./join.ts";
import { createMemberTools } from "./member-tools.ts";

const NOW = 1_700_000_000_000;
const ME = "s-1";

function row(): RosterSession {
	return { id: ME, label: "gavin", mode: "tui", lastSeen: NOW, mail: 0 };
}

function joinSession(state: { member: boolean }) {
	const session: JoinSession = {
		team: { last: () => undefined, record: () => {} },
		ownRoster: async () => (state.member ? [row()] : []),
		now: () => NOW,
		defer: { self: { get: async () => ({ sessionIdOf: () => ME }) } },
	};
	return session;
}

function ctxWith(branch: unknown[] = []): ExtensionContext {
	return {
		cwd: "/repo",
		sessionManager: { getSessionId: () => ME, getBranch: () => branch },
	} as unknown as ExtensionContext;
}

const AUTOMATIC = ctxWith();
const PLANNING = ctxWith([{ type: "custom", customType: "plan-mode", data: { enabled: true } }]);

function fakeHost(initial: { active?: string[]; tools?: string[] } = {}) {
	let active = [...(initial.active ?? [])];
	let writes = 0;
	const tools = initial.tools ?? ["read", "card", "team"];
	const host = {
		getActiveTools: () => [...active],
		setActiveTools: (names: string[]) => {
			writes += 1;
			active = [...names];
		},
		getAllTools: () => tools.map((name) => ({ name })) as unknown as ReturnType<ExtensionAPI["getAllTools"]>,
	};
	return {
		host,
		active: () => [...active],
		writes: () => writes,
		replace: (names: string[]) => {
			active = [...names];
		},
	};
}

function toolsFor(
	host: Parameters<typeof createMemberTools>[0],
	hasGit: () => Promise<boolean> = async () => true,
	joined: () => Promise<boolean> = async () => false,
) {
	return createMemberTools(host, { hasGit, joined });
}

describe("createMemberTools", () => {
	test("a solo non-member in a git repository gets neither round tool, and a repeat sync writes nothing", async () => {
		const fake = fakeHost({ active: ["read"], tools: ["read", "card", "team"] });
		const tools = toolsFor(fake.host);
		await tools.sync(AUTOMATIC);
		expect(fake.active()).toEqual(["read"]);
		expect(fake.writes()).toBe(0);
		await tools.sync(AUTOMATIC);
		expect(fake.writes()).toBe(0);
	});

	test("a solo sync drops a stale card or team, and a joined session gets both tools", async () => {
		let joined = false;
		const fake = fakeHost({ active: ["read", "card", "team"], tools: ["read", "card", "team"] });
		const tools = toolsFor(
			fake.host,
			async () => true,
			async () => joined,
		);
		await tools.sync(AUTOMATIC);
		expect(fake.active()).toEqual(["read"]);
		joined = true;
		const writes = fake.writes();
		await tools.activate(AUTOMATIC);
		expect(fake.active()).toEqual(["read", "card", "team"]);
		await tools.activate(AUTOMATIC);
		expect(fake.writes()).toBe(writes + 1);
	});

	test("leave or lapse drops both tools at the boundary and calls onWithdraw", async () => {
		let joined = true;
		let withdrawn = 0;
		const fake = fakeHost({ active: ["read"], tools: ["read", "card", "team"] });
		const tools = createMemberTools(fake.host, {
			hasGit: async () => true,
			joined: async () => joined,
			onWithdraw: async () => {
				withdrawn += 1;
			},
		});
		await tools.sync(AUTOMATIC);
		expect(fake.active()).toEqual(["read", "card", "team"]);
		joined = false;
		await tools.sync(AUTOMATIC);
		expect(fake.active()).toEqual(["read"]);
		expect(withdrawn).toBe(1);
	});

	test("a writer that removes the names is repaired at the boundary", async () => {
		const fake = fakeHost({ active: ["read"], tools: ["read", "card", "team"] });
		const tools = toolsFor(
			fake.host,
			async () => true,
			async () => true,
		);
		await tools.sync(AUTOMATIC);
		fake.replace(["edit", "read"]);
		await tools.sync(AUTOMATIC);
		expect(fake.active()).toEqual(["edit", "read", "card", "team"]);
		expect(fake.writes()).toBe(2);
	});

	test("outside a git repository neither tool is offered, joined or not", async () => {
		const member = fakeHost({ active: ["read", "card", "team"], tools: ["read", "card", "team"] });
		await toolsFor(
			member.host,
			async () => false,
			async () => true,
		).sync(AUTOMATIC);
		expect(member.active()).toEqual(["read"]);
		expect(member.writes()).toBe(1);

		const solo = fakeHost({ active: ["read"], tools: ["read", "card", "team"] });
		const soloTools = toolsFor(solo.host, async () => false);
		await soloTools.sync(AUTOMATIC);
		await soloTools.activate(AUTOMATIC);
		expect(solo.active()).toEqual(["read"]);
		expect(solo.writes()).toBe(0);
	});

	test("plan mode stays authoritative: activation while planning adds nothing, and the next sync adds after exit", async () => {
		const fake = fakeHost({ active: ["read", "plan"], tools: ["read", "plan", "card", "team"] });
		const tools = toolsFor(
			fake.host,
			async () => true,
			async () => true,
		);
		await tools.sync(PLANNING);
		await tools.activate(PLANNING);
		expect(fake.active()).toEqual(["read", "plan"]);
		expect(fake.writes()).toBe(0);
		await tools.sync(AUTOMATIC);
		expect(fake.active()).toEqual(["read", "plan", "card", "team"]);
		expect(fake.writes()).toBe(1);
	});
});

describe("registerMember boundaries", () => {
	function harness(state: { member: boolean }) {
		let active = ["read"];
		let writes = 0;
		const handlers = new Map<string, Array<(event: unknown, ctx: ExtensionContext) => unknown>>();
		const pi = {
			on: (event: string, handler: (payload: unknown, ctx: ExtensionContext) => unknown) => {
				const list = handlers.get(event) ?? [];
				list.push(handler);
				handlers.set(event, list);
				return () => {};
			},
			registerCommand: () => {},
			registerTool: () => {},
			events: { on: () => () => {}, emit: () => {} },
			getActiveTools: () => [...active],
			setActiveTools: (names: string[]) => {
				writes += 1;
				active = [...names];
			},
			getAllTools: () => ["read", "card", "team"].map((name) => ({ name })),
		} as unknown as ExtensionAPI;
		markBusLoaded(pi);
		const session = joinSession(state);
		const window = {
			...session,
			defer: {
				self: session.defer.self,
				seat: { get: async () => ({}) },
				teammate: { get: async () => ({}) },
				join: {
					get: async () => ({
						onTeam,
						teamGateRefusal: async () =>
							state.member
								? undefined
								: "Not on the team: the session bus has no record of this session. Join with `/team join <label>`.",
					}),
				},
			},
			store: async () => ({}),
			who: async () => ({}),
			roster: async () => [],
		} as unknown as TeamWindow;
		registerMember(pi, { window, hasGit: async () => true });
		const emit = async (event: string): Promise<void> => {
			for (const handler of handlers.get(event) ?? []) await handler({}, AUTOMATIC);
		};
		return {
			emit,
			active: () => [...active],
			writes: () => writes,
		};
	}

	test("reconciles on session_start, session_tree and before_agent_start, and follows membership", async () => {
		const state = { member: true };
		const run = harness(state);
		await run.emit("session_start");
		expect(run.active()).toEqual(["read", "card", "team"]);
		expect(run.writes()).toBe(1);
		state.member = false;
		await run.emit("session_tree");
		expect(run.active()).toEqual(["read"]);
		expect(run.writes()).toBe(2);
		state.member = true;
		await run.emit("before_agent_start");
		expect(run.active()).toEqual(["read", "card", "team"]);
		expect(run.writes()).toBe(3);
	});

	test("a solo session gets neither tool and a later join activates both", async () => {
		const state = { member: false };
		const run = harness(state);
		await run.emit("session_start");
		expect(run.active()).toEqual(["read"]);
		state.member = true;
		await run.emit("before_agent_start");
		expect(run.active()).toEqual(["read", "card", "team"]);
	});
});
