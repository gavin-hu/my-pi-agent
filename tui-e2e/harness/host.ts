/**
 * The minimal ExtensionAPI/ExtensionContext double the terminal e2e package registers real
 * extensions against: recorded notices, queued dialogs and `ui.custom` mounted in the frame.
 */

import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { type Component, Text } from "@earendil-works/pi-tui";
import type { HeadlessScreen } from "./screen.ts";

/** One notification the host recorded. */
export interface Notice {
	message: string;
	kind?: string;
}

/** One tool result as the host's tool contract carries it. */
export interface ToolResult {
	content: Array<{ type: string; text?: string }>;
	details?: unknown;
	isError?: boolean;
}

/** One tool call's rendered exchange. */
export interface ToolExchange {
	name: string;
	args: Record<string, unknown>;
	result: ToolResult;
	call: Component;
	resultComponent: Component;
	text: string;
}

/** The parts of a registered tool this host drives. */
export interface RegisteredTool {
	name: string;
	execute: (
		toolCallId: string,
		params: unknown,
		signal: unknown,
		onUpdate: unknown,
		ctx: ExtensionContext,
	) => Promise<ToolResult>;
	renderCall?: (args: unknown, theme: Theme, context: unknown) => Component;
	renderResult?: (result: unknown, options: { expanded?: boolean }, theme: Theme, context: unknown) => Component;
}

/** What `pi.exec` answers with. */
export interface ExecResult {
	stdout: string;
	stderr: string;
	code: number;
}

/** The exec seam the host's `pi.exec` calls, running the command in a directory. */
export type ExecSeam = (command: string, args: string[], options?: { cwd?: string }) => Promise<ExecResult>;

/** A tool call started without waiting for its result. */
export interface PendingToolCall {
	readonly name: string;
	readonly args: Record<string, unknown>;
	/** Wait for the call to finish and return its rendered exchange. */
	settle(): Promise<ToolExchange>;
}

/** The parts of a registered command this host drives. */
export interface RegisteredCommand {
	description?: string;
	handler: (args: string, ctx: ExtensionContext) => Promise<void> | void;
	getArgumentCompletions?: (prefix: string) => unknown;
}

/** Identity theme so rendered text stays assertable. */
export const plainTheme = {
	fg: (_role: string, text: string) => text,
	bg: (_role: string, text: string) => text,
	bold: (text: string) => text,
	inverse: (text: string) => text,
} as unknown as Theme;

/** The render context a product tool renderer reads. */
function renderContext(lastComponent: unknown, expanded: boolean, cwd: string): unknown {
	return {
		args: {},
		toolCallId: "call-1",
		invalidate: () => {},
		lastComponent,
		state: {},
		cwd,
		executionStarted: true,
		argsComplete: true,
		isPartial: false,
		expanded,
		showImages: false,
		isError: false,
		durationMs: undefined,
		outputPad: 0,
		keyText: () => "",
		keyHint: () => "",
	};
}

/** The event bus a registered extension may subscribe to. */
class HostEvents {
	private readonly listeners = new Map<string, Set<(data: unknown) => void>>();

	on(channel: string, handler: (data: unknown) => void): () => void {
		const set = this.listeners.get(channel) ?? new Set();
		set.add(handler);
		this.listeners.set(channel, set);
		return () => set.delete(handler);
	}

	emit(channel: string, data: unknown): void {
		for (const handler of this.listeners.get(channel) ?? []) handler(data);
	}
}

export interface HostOptions {
	screen: HeadlessScreen;
	cwd: string;
	sessionId: string;
	sessionName?: string;
	now: () => number;
	/** The command runner behind `pi.exec`; absent answers a failed command. */
	exec?: ExecSeam;
}

export interface TuiHost {
	readonly pi: ExtensionAPI;
	readonly ctx: ExtensionContext;
	readonly screen: HeadlessScreen;
	readonly notices: Notice[];
	readonly tools: Map<string, RegisteredTool>;
	readonly commands: Map<string, RegisteredCommand>;
	readonly customCalls: unknown[];
	readonly selects: string[][];
	readonly confirms: Array<{ title: string; message: string }>;
	readonly editorCalls: Array<{ title: string; prefill?: string }>;
	/** Every status line a caller set, by key. */
	readonly statuses: Map<string, string | undefined>;
	/** Every nested `ctx.executeTool` call this host dispatched. */
	readonly executeToolCalls: Array<{ name: string; args: Record<string, unknown>; result: ToolResult }>;
	/** The session branch this host recorded: custom entries and tool-result messages. */
	branch(): readonly unknown[];
	/** Queue a dialog answer for `select`, `confirm`, `editor` or `input`. */
	setSelect(value: string | undefined): void;
	setConfirm(value: boolean | undefined): void;
	setEditor(value: string | undefined): void;
	setInput(value: string | undefined): void;
	/** Run one registered command with the host context and return the notices it added. */
	runCommand(name: string, args?: string): Promise<{ notices: Notice[] }>;
	/** Run one registered tool, rendering its real call and result components. */
	callTool(name: string, args: Record<string, unknown>, options?: { expanded?: boolean }): Promise<ToolExchange>;
	/** Start one registered tool without waiting for it; settle with the finished exchange. */
	startTool(name: string, args: Record<string, unknown>, options?: { expanded?: boolean }): PendingToolCall;
	/** Run every handler registered for an event, answering with their results in order. */
	emit(event: string, payload?: unknown): Promise<unknown[]>;
}

/** Build one host double around a frame and a working directory. */
export function createHost(options: HostOptions): TuiHost {
	const { screen, cwd, sessionId } = options;
	const notices: Notice[] = [];
	const tools = new Map<string, RegisteredTool>();
	const commands = new Map<string, RegisteredCommand>();
	const customCalls: unknown[] = [];
	const selects: string[][] = [];
	const confirms: Array<{ title: string; message: string }> = [];
	const editorCalls: Array<{ title: string; prefill?: string }> = [];
	const handlers = new Map<string, Array<(event: unknown, ctx: ExtensionContext) => unknown>>();
	const events = new HostEvents();
	const statuses = new Map<string, string | undefined>();
	const widgets = new Map<string, unknown>();
	const branchEntries: unknown[] = [];
	const executeToolCalls: Array<{ name: string; args: Record<string, unknown>; result: ToolResult }> = [];
	let activeTools: string[] = [];
	const selectAnswers: Array<string | undefined> = [];
	const confirmAnswers: boolean[] = [];
	const editorAnswers: Array<string | undefined> = [];
	const inputAnswers: Array<string | undefined> = [];
	let callSeq = 0;

	/** The tool-result message the branch carries so replays see what a call recorded. */
	const recordResult = (name: string, result: ToolResult): void => {
		branchEntries.push({
			type: "message",
			message: { role: "toolResult", toolName: name, content: result.content, details: result.details },
		});
	};

	const ui = {
		theme: plainTheme,
		setHeader: () => {},
		setFooter: () => {},
		setStatus: (key: string, text?: string) => {
			if (text === undefined) statuses.delete(key);
			else statuses.set(key, text);
		},
		setWidget: (key: string, content: unknown) => {
			widgets.set(key, content);
		},
		notify: (message: string, kind?: string) => {
			notices.push({ message, kind });
		},
		confirm: async (title: string, message: string) => {
			confirms.push({ title, message });
			return confirmAnswers.shift() ?? false;
		},
		select: async (_title: string, labels: string[] = []) => {
			selects.push(labels);
			return selectAnswers.shift();
		},
		editor: async (title: string, prefill?: string) => {
			editorCalls.push({ title, prefill });
			return editorAnswers.shift();
		},
		input: async () => inputAnswers.shift(),
		getEditorText: () => "",
		setEditorText: () => {},
		custom: (factory: unknown) =>
			new Promise((resolve) => {
				customCalls.push(factory);
				let settled = false;
				const done = (value: unknown) => {
					if (settled) return;
					settled = true;
					screen.show(new Text(""));
					resolve(value);
				};
				try {
					const produced = (factory as (...args: unknown[]) => unknown)(screen.tui, plainTheme, {}, done);
					if (produced !== undefined && produced !== null) {
						const asPromise = produced as PromiseLike<unknown>;
						if (typeof asPromise.then === "function") {
							asPromise.then(
								(component) => {
									if (component !== undefined && component !== null && !settled) {
										screen.show(component as Component);
									}
								},
								() => resolve(undefined),
							);
						} else if (!settled) {
							screen.show(produced as Component);
						}
					}
				} catch {
					resolve(undefined);
				}
			}),
	};

	const sessionManager = {
		getSessionId: () => sessionId,
		getLeafId: () => "leaf-1",
		getSessionName: () => options.sessionName,
		getCwd: () => cwd,
		getBranch: () => [...branchEntries],
		getEntries: () => [...branchEntries],
	};

	const runRegistered = async (name: string, args: Record<string, unknown>): Promise<ToolResult> => {
		const tool = tools.get(name);
		if (tool === undefined) throw new Error(`tool ${name} was not registered`);
		const result = await tool.execute(`call-${++callSeq}`, args, undefined, undefined, ctx);
		recordResult(name, result);
		return result;
	};

	const ctx = {
		mode: "tui",
		hasUI: true,
		cwd,
		ui,
		sessionManager,
		tools: [],
		isProjectTrusted: () => true,
		isIdle: () => true,
		abort: () => {},
		waitForIdle: async () => {},
		navigateTree: async () => ({ cancelled: false }),
		executeTool: async (name: string, args: Record<string, unknown>) => {
			const tool = tools.get(name);
			if (tool === undefined) {
				const result: ToolResult = {
					content: [{ type: "text", text: `tool ${name} is not registered` }],
					isError: true,
				};
				return { isError: true, toolCall: { name, arguments: args }, result };
			}
			const result = await runRegistered(name, args);
			executeToolCalls.push({ name, args, result });
			return { isError: result.isError === true, toolCall: { name, arguments: args }, result };
		},
		newSession: async () => ({ cancelled: true }),
	} as unknown as ExtensionContext;

	const pi = {
		on: (event: string, handler: (payload: unknown, ctx: ExtensionContext) => unknown) => {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
			return () => {};
		},
		registerTool: (tool: unknown) => {
			const registered = tool as RegisteredTool;
			tools.set(registered.name, registered);
		},
		registerCommand: (name: string, command: unknown) => {
			commands.set(name, command as RegisteredCommand);
		},
		registerShortcut: () => {},
		registerEntryRenderer: () => {},
		registerMessageRenderer: () => {},
		registerToolRenderer: () => {},
		registerMarkdownTransformer: () => {},
		registerFlag: () => {},
		getFlag: () => false,
		appendEntry: (type: string, data?: unknown) => {
			branchEntries.push({ type: "custom", customType: type, data });
		},
		sendUserMessage: () => {},
		sendMessage: () => {},
		getActiveTools: () => [...activeTools],
		setActiveTools: (names: string[]) => {
			activeTools = [...new Set(names)];
		},
		setSessionName: () => {},
		getSessionName: () => options.sessionName,
		getAllTools: () => [...tools.values()],
		getSettings: () => ({ compaction: { enabled: true } }),
		events,
		exec: async (command: string, args: string[], execOptions?: { cwd?: string }) => {
			if (options.exec === undefined) return { stdout: "", stderr: "", code: 1 };
			return await options.exec(command, args, { cwd: execOptions?.cwd ?? cwd });
		},
	} as unknown as ExtensionAPI;

	const callTool = async (
		name: string,
		args: Record<string, unknown>,
		callOptions: { expanded?: boolean } = {},
	): Promise<ToolExchange> => {
		const tool = tools.get(name);
		if (tool === undefined) throw new Error(`tool ${name} was not registered`);
		const result = await runRegistered(name, args);
		const expanded = callOptions.expanded === true;
		const call =
			tool.renderCall?.(args, plainTheme, renderContext(undefined, expanded, cwd)) ??
			new Text(`${name} ${JSON.stringify(args)}`);
		const resultComponent =
			tool.renderResult?.(result, { expanded }, plainTheme, renderContext(call, expanded, cwd)) ??
			new Text(result.content.map((part) => part.text ?? "").join("\n"));
		const exchange: ToolExchange = {
			name,
			args,
			result,
			call,
			resultComponent,
			text: result.content.map((part) => part.text ?? "").join("\n"),
		};
		return exchange;
	};

	return {
		pi,
		ctx,
		screen,
		notices,
		tools,
		commands,
		customCalls,
		selects,
		confirms,
		editorCalls,
		statuses,
		executeToolCalls,
		branch: () => [...branchEntries],
		setSelect: (value) => {
			selectAnswers.push(value);
		},
		setConfirm: (value) => {
			if (value !== undefined) confirmAnswers.push(value);
		},
		setEditor: (value) => {
			editorAnswers.push(value);
		},
		setInput: (value) => {
			inputAnswers.push(value);
		},
		runCommand: async (name, args = "") => {
			const command = commands.get(name);
			if (command === undefined) throw new Error(`command ${name} was not registered`);
			const before = notices.length;
			await command.handler(args, ctx);
			return { notices: notices.slice(before) };
		},
		callTool,
		startTool: (name, args, callOptions = {}) => {
			const settled = callTool(name, args, callOptions);
			return { name, args, settle: () => settled };
		},
		emit: async (event, payload) => {
			const results: unknown[] = [];
			for (const handler of handlers.get(event) ?? []) results.push(await handler(payload, ctx));
			return results;
		},
	};
}
