/**
 * One session, driven the way Pi drives an extension: the factory, the registrations it
 * makes, the rows it writes, and the branch those rows are.
 *
 * The doubles already existed — `createFakePi` is a superset `ExtensionAPI` and `fakeCtx` an
 * `ExtensionContext` — but each was built on its own, so `appendEntry` pushed onto one list
 * while `sessionManager.getBranch()` returned another the suite had typed by hand. A suite
 * could therefore assert a replay without ever reading what the extension wrote: the write and
 * the read were never the same array, which is exactly the invariant ("state that survives
 * `/resume` lives in the details or a custom entry, rebuilt from the branch") failing to be
 * testable. Here they are one array, and `restart()` opens a second session over it.
 *
 * Both kinds of write land in it, because the host writes both: `pi.appendEntry` a custom entry,
 * and then — when `execute` returns — the call's tool result. `goal` publishes a custom entry and
 * `todo` publishes tool-result `details`, and a double that carried only one of them would fit one
 * extension and misrepresent the other.
 *
 * The kernel is plumbing, not judgement: it exposes the recorders and the branch, and says
 * nothing about what a session *shows*. A projection belongs to the surface that shows it.
 *
 * Deliberate limits, so nothing here has to be guessed at later: the branch holds no *messages*
 * the conversation would have carried, and a run's model turns are not replayed. Clock, child and
 * socket arrive with the first extension that reaches one.
 */

import type { AgentToolResult, ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Check, Errors } from "typebox/value";
import { fakeCtx, type FakeCtxResult } from "../helpers/context.ts";
import { toolResultEntry } from "../helpers/entries.ts";
import { createFakePi, emitCollect } from "../helpers/fakes.ts";
import { callTool } from "../helpers/tools.ts";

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
	/** The working directory the context reports; a temp dir keeps a config read off this repo. */
	cwd?: string;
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
	/** Whether `session_shutdown` has fired. A closed session acts on nothing; it still reads. */
	readonly closed: boolean;
	/** The custom entries the extension appended, in order — the branch rows of that kind. */
	readonly entries: readonly AppendedEntry[];
	/** The whole branch, both kinds of write, as `sessionManager.getBranch()` would hand it. */
	branch(): unknown[];
	/** Call a registered tool as Pi does, once its arguments pass the tool's own schema. */
	call(name: string, params: unknown): Promise<AgentToolResult<unknown>>;
	/** Run a registered command with its argument text. */
	command(name: string, arg: string): Promise<void>;
	/** Run every handler registered for an event, collecting their results. */
	emit(event: string, payload?: unknown): Promise<unknown[]>;
	/**
	 * Fire `session_shutdown` and close the session, as the host does when a session ends: the
	 * extension clears its rail, and every later act is refused. Reading what the session did — its
	 * branch, its entries, its record — stays legal, and `restart()` opens the next one over it.
	 */
	shutdown(): Promise<void>;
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

async function open(factory: SessionFactory, rows: unknown[], options: SessionOptions): Promise<Session> {
	const fake = createFakePi();
	// The kernel's one intervention on the double: every session appends to the one branch, so a
	// `restart()` folds exactly what the previous session wrote. Without this the fake's own list
	// and the context's branch are two arrays, which is the defect this helper exists to remove.
	fake.pi.appendEntry = (customType: string, data?: unknown) => {
		rows.push({ type: "custom", customType, data });
	};
	const record = fakeCtx({ mode: options.mode ?? "tui", hasUI: options.hasUI, cwd: options.cwd, branch: rows });
	const ctx = record.ctx as ExtensionContext;

	factory(fake.pi as ExtensionAPI);

	// Unguarded on purpose: `shutdown` fires the event through this, and a session that guarded the
	// event it ends on could not end at all.
	const fire = (event: string, payload?: unknown): Promise<unknown[]> =>
		emitCollect(fake.pi, event, payload, record.ctx);
	let closed = false;
	/** The one refusal, naming the way out the way the missing-tool message names its cause. */
	const assertOpen = (): void => {
		if (closed) throw new Error("this session has shut down: restart() opens the next one over the same branch");
	};

	const handle: Session = {
		pi: fake.pi as ExtensionAPI,
		ctx,
		tools: fake.tools as ReadonlyMap<string, RegisteredTool>,
		commands: fake.commands as ReadonlyMap<string, RegisteredCommand>,
		record,
		// The one cast here: `rows` holds both kinds of branch write, and this is the kind filter
		// over a shape the host's own `BranchEntryLike` declares.
		get entries(): readonly AppendedEntry[] {
			return rows.filter((row): row is AppendedEntry => (row as { type?: unknown }).type === "custom");
		},
		branch: () => [...rows],
		get closed(): boolean {
			return closed;
		},
		async call(name, params) {
			assertOpen();
			const tool = fake.tools.get(name) as RegisteredTool | undefined;
			if (tool === undefined) throw new Error(`the extension registered no tool named "${name}"`);
			// The host validates before `execute` ever runs, so a case that passed the wrong shape
			// would be testing a call Pi never makes.
			const invalid = Check(tool.parameters, params) ? [] : [...Errors(tool.parameters, params)];
			const [first] = invalid;
			if (first !== undefined) {
				throw new Error(`"${name}" would never receive that: ${first.message} at ${first.instancePath || "/"}`);
			}
			const result = (await callTool(tool, params, record.ctx)) as AgentToolResult<unknown>;
			// The host appends a call's result to the branch as `execute` returns, and an extension
			// that replays through `details` reads it there. A double that kept the result only in
			// the caller's hand would never let such an extension replay at all.
			rows.push(toolResultEntry(name, result.details));
			return result;
		},
		async command(name, arg) {
			assertOpen();
			const command = fake.commands.get(name) as RegisteredCommand | undefined;
			if (command === undefined) throw new Error(`the extension registered no command named "${name}"`);
			await command.handler(arg, record.ctx);
		},
		emit: (event, payload) => {
			assertOpen();
			return fire(event, payload);
		},
		async shutdown() {
			// Emit first, then close: an extension's handler must run while the session is still open.
			if (closed) return;
			await fire("session_shutdown", {});
			closed = true;
		},
		restart: (next?: SessionOptions) => open(factory, rows, next ?? options),
	};

	await fire("session_start", { reason: "startup" });
	return handle;
}
