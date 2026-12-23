/**
 * Membership's active tool list: hidden before a join, active at the boundary, and always derived
 * from the live host set rather than a cached flag.
 *
 * The cases cover the edges #1869 names: loaded-bus non-member, member, join activation, leave/lapse
 * withdrawal at the next boundary, solo board without a bus, re-add when another writer removes the
 * names, plan mode's authority, the round's git precondition, and the entry wiring on `session_start`,
 * `session_tree` and `before_agent_start`.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import type { TeamWindow } from "../member/window.ts";
import { registerMember } from "../member/register.ts";
import { createMemberTools, type JoinSession } from "./join.ts";

const NOW = 1_700_000_000_000;
const ME = "s-1";

/** A live record for the asking session, with no pid so id membership decides it. */
function row(): RosterSession {
	return { id: ME, label: "gavin", mode: "tui", lastSeen: NOW, mail: 0 };
}

/** A session whose membership a case toggles between reads. */
function joinSession(state: { member: boolean }) {
	const session: JoinSession = {
		team: { last: () => undefined, record: () => {} },
		ownRoster: async () => (state.member ? [row()] : []),
		now: () => NOW,
		defer: { self: { get: async () => ({ sessionIdOf: () => ME }) } },
	};
	return session;
}

/** A context with a fixed session id and the branch plan mode is read from. */
function ctxWith(branch: unknown[] = []): ExtensionContext {
	return {
		cwd: "/repo",
		sessionManager: { getSessionId: () => ME, getBranch: () => branch },
	} as unknown as ExtensionContext;
}

const AUTOMATIC = ctxWith();
const PLANNING = ctxWith([{ type: "custom", customType: "plan-mode", data: { enabled: true } }]);

/** A host with an active set, registered tools, and the writes it was asked for. */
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

/** The tools over a fake host, inside a git repository unless a case says otherwise. */
function toolsFor(
	host: Parameters<typeof createMemberTools>[0],
	state: { member: boolean },
	hasGit: () => Promise<boolean> = async () => true,
) {
	return createMemberTools(host, joinSession(state), { hasGit });
}

describe("createMemberTools", () => {
	test("a loaded-bus non-member has neither card nor team and costs no write", async () => {
		const fake = fakeHost({ active: ["read"], tools: ["read", "card", "team"] });
		const state = { member: false };
		const tools = toolsFor(fake.host, state);
		await tools.sync(AUTOMATIC);
		expect(fake.active()).toEqual(["read"]);
		expect(fake.writes()).toBe(0);
	});

	test("a member gets both names appended after the surviving order, and a repeat sync writes nothing", async () => {
		const fake = fakeHost({ active: ["read", "git"], tools: ["read", "git", "card", "team"] });
		const state = { member: true };
		const tools = toolsFor(fake.host, state);
		await tools.sync(AUTOMATIC);
		expect(fake.active()).toEqual(["read", "git", "card", "team"]);
		expect(fake.writes()).toBe(1);
		await tools.sync(AUTOMATIC);
		expect(fake.writes()).toBe(1);
	});

	test("a join activates immediately, additions-only, keeping surviving order", async () => {
		const fake = fakeHost({ active: ["read", "team"], tools: ["read", "team", "card"] });
		const state = { member: false };
		const tools = toolsFor(fake.host, state);
		await tools.activate(AUTOMATIC);
		expect(fake.active()).toEqual(["read", "team", "card"]);
		expect(fake.writes()).toBe(1);
		await tools.activate(AUTOMATIC);
		expect(fake.writes()).toBe(1);
	});

	test("leave or lapse withdraws at the next boundary, preserving the remaining order", async () => {
		const fake = fakeHost({ active: ["read"], tools: ["read", "card", "team"] });
		const state = { member: true };
		const tools = toolsFor(fake.host, state);
		await tools.sync(AUTOMATIC);
		expect(fake.active()).toEqual(["read", "card", "team"]);
		state.member = false;
		await tools.sync(AUTOMATIC);
		expect(fake.active()).toEqual(["read"]);
		expect(fake.writes()).toBe(2);
	});

	test("a writer that removes the names while membership stands is repaired at the boundary", async () => {
		const fake = fakeHost({ active: ["read"], tools: ["read", "card", "team"] });
		const state = { member: true };
		const tools = toolsFor(fake.host, state);
		await tools.sync(AUTOMATIC);
		fake.replace(["edit", "read"]);
		await tools.sync(AUTOMATIC);
		expect(fake.active()).toEqual(["edit", "read", "card", "team"]);
		expect(fake.writes()).toBe(2);
	});

	test("a solo board with no bus loaded keeps card and never activates team", async () => {
		const fake = fakeHost({ active: ["read"], tools: ["read", "card"] });
		const state = { member: false };
		const tools = toolsFor(fake.host, state);
		await tools.sync(AUTOMATIC);
		expect(fake.active()).toEqual(["read", "card"]);
		expect(fake.writes()).toBe(1);
		await tools.activate(AUTOMATIC);
		expect(fake.active()).toEqual(["read", "card"]);
		expect(fake.writes()).toBe(1);
	});

	test("outside a git repository neither tool is offered, solo board or member", async () => {
		const member = fakeHost({ active: ["read", "card", "team"], tools: ["read", "card", "team"] });
		const memberState = { member: true };
		await toolsFor(member.host, memberState, async () => false).sync(AUTOMATIC);
		expect(member.active()).toEqual(["read"]);
		expect(member.writes()).toBe(1);

		const solo = fakeHost({ active: ["read"], tools: ["read", "card"] });
		const soloState = { member: false };
		const soloTools = toolsFor(solo.host, soloState, async () => false);
		await soloTools.sync(AUTOMATIC);
		await soloTools.activate(AUTOMATIC);
		expect(solo.active()).toEqual(["read"]);
		expect(solo.writes()).toBe(0);
	});

	test("plan mode stays authoritative: joining while planning adds nothing, and the next sync adds after exit", async () => {
		const fake = fakeHost({ active: ["read", "plan"], tools: ["read", "plan", "card", "team"] });
		const state = { member: true };
		const tools = toolsFor(fake.host, state);
		await tools.sync(PLANNING);
		await tools.activate(PLANNING);
		expect(fake.active()).toEqual(["read", "plan"]);
		expect(fake.writes()).toBe(0);
		await tools.sync(AUTOMATIC);
		expect(fake.active()).toEqual(["read", "plan", "card", "team"]);
		expect(fake.writes()).toBe(1);
	});

	test("plan mode still withdraws a non-member's stale names without activating anything", async () => {
		const fake = fakeHost({ active: ["read", "card", "team"], tools: ["read", "card", "team"] });
		const state = { member: false };
		const tools = toolsFor(fake.host, state);
		await tools.sync(PLANNING);
		expect(fake.active()).toEqual(["read"]);
		expect(fake.writes()).toBe(1);
	});
});

describe("registerMember boundaries", () => {
	test("reconciles on session_start, session_tree and before_agent_start", async () => {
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
		const state = { member: true };
		const session = joinSession(state);
		const window = {
			...session,
			defer: {
				self: session.defer.self,
				seat: { get: async () => ({}) },
				teammate: { get: async () => ({}) },
				join: { get: async () => ({}) },
			},
			store: async () => ({}),
			who: async () => ({}),
			roster: async () => [],
		} as unknown as TeamWindow;
		registerMember(pi, { window, hasGit: async () => true });
		const emit = async (event: string): Promise<void> => {
			for (const handler of handlers.get(event) ?? []) await handler({}, AUTOMATIC);
		};
		await emit("session_start");
		expect(active).toEqual(["read", "card", "team"]);
		expect(writes).toBe(1);
		active = ["read"];
		await emit("session_tree");
		expect(active).toEqual(["read", "card", "team"]);
		expect(writes).toBe(2);
		active = ["read"];
		await emit("before_agent_start");
		expect(active).toEqual(["read", "card", "team"]);
		expect(writes).toBe(3);
		state.member = false;
		await emit("before_agent_start");
		expect(active).toEqual(["read"]);
		expect(writes).toBe(4);
	});
});
