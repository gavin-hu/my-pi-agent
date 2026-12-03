/**
 * One session, driven the way Pi drives an extension: the factory, the registrations it
 * makes, the entries it writes, and the branch those entries are.
 *
 * The doubles already existed — `createFakePi` is a superset `ExtensionAPI` and `fakeCtx` an
 * `ExtensionContext` — but each was built on its own, so `appendEntry` pushed onto one list
 * while `sessionManager.getBranch()` returned another the suite had typed by hand. A suite
 * could therefore assert a replay without ever reading what the extension wrote: the write and
 * the read were never the same array, which is exactly the invariant ("state that survives
 * `/resume` lives in the details or a custom entry, rebuilt from the branch") failing to be
 * testable. Here they are one array, and `restart()` opens a second session over it.
 *
 * The kernel is plumbing, not judgement: it exposes the recorders and the branch, and says
 * nothing about what a session *shows*. A projection belongs to the surface that shows it.
 *
 * Deliberate limits, so nothing here has to be guessed at later: the branch holds what the
 * extension wrote and no tool-result entry, because a result's details would let `goal`'s
 * legacy fold arm answer for the entry this card exists to prove. Clock, disk, child and socket
 * arrive with the first extension that reaches one.
 */

import type { AgentToolResult, ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Check, Errors } from "typebox/value";
import { fakeCtx, type FakeCtxResult } from "../context.ts";
import { createFakePi, emitCollect } from "../fakes.ts";
import { callTool } from "../tools.ts";

/** A factory as the host loads it: the extension's default export. */
export type SessionFactory = (pi: ExtensionAPI) => void;

/** A custom entry as `pi.appendEntry` writes it and as a branch carries it. */
export interface AppendedEntry {
	readonly type: "custom";
	readonly customType: string;
	readonly data?: unknown;
}

/** What a session is opened with: the host's mode, which decides whether a rail is drawn. */
export interface SessionOptions {
	/** `"tui"` by default, so the surfaces that draw are drawn. */
	mode?: string;
	hasUI?: boolean;
}

/** A registered tool, spelled from the host's own registration so the two cannot drift. */
export type RegisteredTool = Parameters<ExtensionAPI["registerTool"]>[0];

/** A registered command, likewise. */
export type RegisteredCommand = Parameters<ExtensionAPI["registerCommand"]>[1];

export interface Session {
	/** The double itself, for a case that must reach a hook the handle does not model. */
	readonly pi: ExtensionAPI;
	/** The context, wired to the same branch as the double. */
	readonly ctx: ExtensionContext;
	/** What the factory registered. */
	readonly tools: ReadonlyMap<string, RegisteredTool>;
	readonly commands: ReadonlyMap<string, RegisteredCommand>;
	/** The recorders `fakeCtx` keeps: notices, widgets, tool calls, dialogs. */
	readonly record: FakeCtxResult;
	/** What the extension wrote, in order. */
	readonly entries: readonly AppendedEntry[];
	/** The same entries as the branch the host would hand `sessionManager.getBranch()`. */
	branch(): unknown[];
	/** Call a registered tool as Pi does, once its arguments pass the tool's own schema. */
	call(name: string, params: unknown): Promise<AgentToolResult<unknown>>;
	/** Run a registered command with its argument text. */
	command(name: string, arg: string): Promise<void>;
	/** Run every handler registered for an event, collecting their results. */
	emit(event: string, payload?: unknown): Promise<unknown[]>;
	/** A second session from the same factory, reading this session's branch and nothing else. */
	restart(options?: SessionOptions): Promise<Session>;
}

/**
 * Open a session on `factory` and fire `session_start`, as the host does when it loads one.
 *
 * A sibling call with no branch is a second, independent session — the way a suite shows that
 * state came from the branch rather than from a module the two happen to share.
 */
export async function openSession(factory: SessionFactory, options: SessionOptions = {}): Promise<Session> {
	return open(factory, [], options);
}

async function open(factory: SessionFactory, entries: AppendedEntry[], options: SessionOptions): Promise<Session> {
	const fake = createFakePi();
	// The kernel's one intervention on the double: every session appends to the one branch, so a
	// `restart()` folds exactly what the previous session wrote. Without this the fake's own list
	// and the context's branch are two arrays, which is the defect this helper exists to remove.
	fake.pi.appendEntry = (customType: string, data?: unknown) => {
		entries.push({ type: "custom", customType, data });
	};
	const record = fakeCtx({ mode: options.mode ?? "tui", hasUI: options.hasUI, branch: entries });
	const ctx = record.ctx as ExtensionContext;

	factory(fake.pi as ExtensionAPI);

	const emit = (event: string, payload?: unknown): Promise<unknown[]> =>
		emitCollect(fake.pi, event, payload, record.ctx);

	const handle: Session = {
		pi: fake.pi as ExtensionAPI,
		ctx,
		tools: fake.tools as ReadonlyMap<string, RegisteredTool>,
		commands: fake.commands as ReadonlyMap<string, RegisteredCommand>,
		record,
		entries,
		branch: () => [...entries],
		async call(name, params) {
			const tool = fake.tools.get(name) as RegisteredTool | undefined;
			if (tool === undefined) throw new Error(`the extension registered no tool named "${name}"`);
			// The host validates before `execute` ever runs, so a case that passed the wrong shape
			// would be testing a call Pi never makes.
			const invalid = Check(tool.parameters, params) ? [] : [...Errors(tool.parameters, params)];
			const [first] = invalid;
			if (first !== undefined) {
				throw new Error(`"${name}" would never receive that: ${first.message} at ${first.instancePath || "/"}`);
			}
			return callTool(tool, params, record.ctx) as Promise<AgentToolResult<unknown>>;
		},
		async command(name, arg) {
			const command = fake.commands.get(name) as RegisteredCommand | undefined;
			if (command === undefined) throw new Error(`the extension registered no command named "${name}"`);
			await command.handler(arg, record.ctx);
		},
		emit,
		restart: (next?: SessionOptions) => open(factory, entries, next ?? options),
	};

	await emit("session_start", { reason: "startup" });
	return handle;
}
