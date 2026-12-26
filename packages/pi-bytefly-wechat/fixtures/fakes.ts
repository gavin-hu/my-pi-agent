/**
 * Typed Pi and theme doubles for the wechat suite.
 *
 * `createFakePi` records what the extension registers and the events it handles, so a
 * case can drive the real registration and lifecycle without a host session. Pack-local
 * because the repo retired the shared `test/` helpers.
 */

import type { ExtensionAPI, ExtensionCommandContext, Theme, ToolDefinition } from "@earendil-works/pi-coding-agent";

/** One event handler the fake Pi holds, in registration order. */
export type FakeHandler = (payload: unknown, ctx: ExtensionCommandContext) => unknown;

/** A completion item the fake command returns, as the suite asserts it. */
export interface FakeCompletionItem {
	value: string;
	label: string;
	description?: string;
}

/** The `/wechat` command surface the suite drives. */
export interface FakeCommand {
	description?: string;
	getArgumentCompletions?: (prefix: string) => FakeCompletionItem[] | null;
	handler: (args: string, ctx: ExtensionCommandContext) => Promise<void> | void;
}

/** A map whose `get` is typed as found: the suite asserts the registration it looks up. */
export interface FakeLookup<T> extends Map<string, T> {
	get(key: string): T;
}

/** The tool result shape the suite reads (`content[0].text`, `details`, `isError`). */
export interface FakeToolResult {
	content: Array<{ type: string; text?: string }>;
	details?: unknown;
	structuredContent?: unknown;
	isError?: boolean;
}

/** A registered tool the suite can execute. */
export interface FakeTool {
	name: string;
	execute: (
		toolCallId: string,
		params: Record<string, unknown>,
		signal?: unknown,
		onUpdate?: unknown,
		ctx?: unknown,
	) => Promise<FakeToolResult>;
}

/** The `ExtensionAPI` the extension sees, with the handler map exposed for `emit`. */
export type FakePiApi = ExtensionAPI & { handlers: Map<string, FakeHandler[]> };

/** A superset `ExtensionAPI` double, with every recorder a wechat case reads. */
export interface FakePi {
	pi: FakePiApi;
	tools: FakeLookup<FakeTool>;
	commands: FakeLookup<FakeCommand>;
	entries: Array<{ type: string; customType: string; data?: unknown }>;
	handlers: Map<string, FakeHandler[]>;
	/** Legacy `{ customType, data }` view of appended entries. */
	appended: Array<{ customType: string; data?: unknown }>;
	sentMessages: Array<{ content: unknown; options: unknown }>;
	activeTools(): string[];
}

/** Build a superset `ExtensionAPI` double, returning its maps for assertions. */
export function createFakePi(): FakePi {
	const tools = new Map<string, FakeTool>() as FakeLookup<FakeTool>;
	const commands = new Map<string, FakeCommand>() as FakeLookup<FakeCommand>;
	const entries: FakePi["entries"] = [];
	const handlers = new Map<string, FakeHandler[]>();
	const appended: Array<{ customType: string; data?: unknown }> = [];
	const sentMessages: Array<{ content: unknown; options: unknown }> = [];
	let active: string[] = [];

	const pi = {
		handlers,
		registerTool: (tool: ToolDefinition) => {
			tools.set(tool.name, tool as unknown as FakeTool);
		},
		registerCommand: (
			name: string,
			options: { description?: string; getArgumentCompletions?: unknown; handler: unknown },
		) => {
			commands.set(name, options as unknown as FakeCommand);
		},
		appendEntry: (customType: string, data?: unknown) => {
			entries.push({ type: "custom", customType, data });
			appended.push({ customType, data });
		},
		sendUserMessage: (content: unknown, sendOptions?: unknown) => {
			sentMessages.push({ content, options: sendOptions });
		},
		getActiveTools: () => [...active],
		setActiveTools: (names: string[]) => {
			active = [...new Set(names)];
		},
		getAllTools: () => [...tools.values()],
		on: (event: string, handler: FakeHandler) => {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
			return () => {
				const index = list.indexOf(handler);
				if (index >= 0) list.splice(index, 1);
			};
		},
		registerShortcut: () => {},
		registerEntryRenderer: () => {},
		registerMessageRenderer: () => {},
		registerToolRenderer: () => {},
		registerMarkdownTransformer: () => {},
		registerFlag: () => {},
		getFlag: () => false,
		sendMessage: () => {},
		getSettings: () => ({}),
	};

	return {
		pi: pi as unknown as FakePiApi,
		tools,
		commands,
		entries,
		handlers,
		appended,
		sentMessages,
		activeTools: () => [...active],
	};
}

/** Run every handler registered for `event`, in registration order. */
export async function emit(
	pi: FakePiApi,
	event: string,
	payload: unknown,
	ctx: ExtensionCommandContext,
): Promise<void> {
	for (const handler of pi.handlers.get(event) ?? []) await handler(payload, ctx);
}

/** Identity theme so rendered text stays assertable. */
export const fakeTheme = {
	fg: (_color: string, text: string) => text,
	bg: (_color: string, text: string) => text,
	bold: (text: string) => text,
	inverse: (text: string) => text,
} as unknown as Theme;

/** Theme that tags text with the requested colour, to assert colour choices. */
export const coloringTheme = {
	fg: (color: string, text: string) => `[${color}]${text}`,
	bg: (color: string, text: string) => `[bg:${color}]${text}`,
	bold: (text: string) => `[bold]${text}`,
	inverse: (text: string) => `[inverse]${text}`,
} as unknown as Theme;
