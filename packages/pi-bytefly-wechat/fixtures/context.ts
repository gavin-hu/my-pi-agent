/**
 * `ExtensionContext` double for the wechat suite.
 *
 * One builder covers the surfaces the wechat commands, extension and lifecycle read,
 * returning the recorder arrays beside the context so a case asserts notices, custom
 * mounts and dialogs directly. Pack-local because the repo retired the shared `test/`
 * helpers.
 */

import type { ExtensionCommandContext, Theme } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { fakeTheme } from "./fakes.ts";

/** The mounted surface as a test drives it: every wechat screen answers keys. */
export type MountedSurface = Component & { handleInput(data: string): void };

/** One custom-component mount the case recorded, callable from a test. */
export type RecordedCustom = (
	tui: unknown,
	theme: Theme,
	keybindings: unknown,
	done: (result: unknown) => void,
) => MountedSurface;

export interface FakeCtxOptions {
	/** Defaults to `"tui"`. `hasUI` defaults to `mode === "tui"`. */
	mode?: string;
	hasUI?: boolean;
	cwd?: string;
	sessionId?: string;
	leafId?: string;
	/** Branch entries returned by `sessionManager.getBranch`. */
	branch?: unknown[];
	/** Entries returned by `sessionManager.getEntries`; defaults to `branch`. */
	entries?: unknown[];
	sessionName?: string | undefined;
	/** Result of the first `ui.confirm`; `undefined` means no selection. */
	confirm?: boolean | undefined;
	/** Result or queue of results for `ui.select`. */
	select?: string | undefined | Array<string | undefined>;
	/** Result or queue of results for `ui.editor`. */
	editor?: string | undefined | Array<string | undefined>;
	input?: string | undefined;
	custom?: unknown;
	theme?: Theme;
	/** Result of `isProjectTrusted`; defaults to `true`. */
	trusted?: boolean;
	isIdle?: () => boolean;
	navigateTree?: (targetId: string) => unknown;
	/** Make every nested `executeTool` call fail; a string also becomes its message. */
	executeError?: boolean | string;
	/** Extra fields merged onto the context after construction. */
	extra?: Record<string, unknown>;
}

export interface FakeCtxResult {
	ctx: ExtensionCommandContext;
	/** Notification messages, in call order. */
	notifications: string[];
	/** Notification messages with the optional second argument. */
	notices: Array<{ message: string; kind?: string }>;
	statuses: Map<string, string | undefined>;
	widgets: Map<string, unknown>;
	widgetCalls: Array<{ key: string; content: unknown }>;
	statusCalls: Array<{ key: string; text: unknown }>;
	toolCalls: Array<{ name: string; args: unknown }>;
	selects: string[][];
	/** Confirmation dialogs opened, in call order. */
	confirms: Array<{ title: string; message: string }>;
	navigations: string[];
	editorSets: string[];
	/** Editor dialogs opened, in call order, with their title and prefill. */
	editorCalls: Array<{ title: string; prefill?: string }>;
	/** The header and footer factories `session_start` installed, by slot. */
	installed: { header?: unknown; footer?: unknown };
	customCalls: RecordedCustom[];
	/** How many times the extension aborted the turn through `ctx.abort()`. */
	aborted: () => number;
	setConfirm(value: boolean | undefined): void;
	setSelect(value: string | undefined | Array<string | undefined>): void;
	setEditor(value: string | undefined | Array<string | undefined>): void;
	setCustom(value: unknown): void;
	setExecuteError(value: boolean | string): void;
}

type DialogResult = string | undefined;

/** Build a superset `ExtensionContext` double, returning its recorder arrays. */
export function fakeCtx(options: FakeCtxOptions = {}): FakeCtxResult {
	const mode = options.mode ?? "tui";
	const hasUI = options.hasUI ?? mode === "tui";
	const cwd = options.cwd ?? process.cwd();
	const branch = options.branch ?? [];
	const entries = options.entries ?? branch;

	const notifications: string[] = [];
	const notices: Array<{ message: string; kind?: string }> = [];
	const statuses = new Map<string, string | undefined>();
	const widgets = new Map<string, unknown>();
	const widgetCalls: Array<{ key: string; content: unknown }> = [];
	const statusCalls: Array<{ key: string; text: unknown }> = [];
	const toolCalls: Array<{ name: string; args: unknown }> = [];
	const selects: string[][] = [];
	const confirms: Array<{ title: string; message: string }> = [];
	const navigations: string[] = [];
	const editorSets: string[] = [];
	const editorCalls: Array<{ title: string; prefill?: string }> = [];
	const customCalls: RecordedCustom[] = [];
	const installed: { header?: unknown; footer?: unknown } = {};
	let aborts = 0;

	let confirmResult = options.confirm;
	let selectResult: DialogResult | DialogResult[] = options.select;
	let editorResult: DialogResult | DialogResult[] = options.editor;
	let customResult = options.custom;
	let executeError: boolean | string = options.executeError ?? false;

	const takeSelect = (): DialogResult => (Array.isArray(selectResult) ? selectResult.shift() : selectResult);
	const takeEditor = (): DialogResult => (Array.isArray(editorResult) ? editorResult.shift() : editorResult);

	const ctx = {
		mode,
		hasUI,
		cwd,
		isProjectTrusted: () => options.trusted ?? true,
		isIdle: options.isIdle ?? (() => true),
		abort: () => {
			aborts += 1;
		},
		waitForIdle: async () => {},
		navigateTree: async (targetId: string) => {
			navigations.push(targetId);
			return options.navigateTree ? options.navigateTree(targetId) : { cancelled: false };
		},
		sessionManager: {
			getSessionId: () => options.sessionId ?? "s1",
			getLeafId: () => options.leafId,
			getSessionName: () => options.sessionName,
			getCwd: () => cwd,
			getBranch: () => branch,
			getEntries: () => entries,
		},
		tools: [],
		ui: {
			theme: options.theme ?? fakeTheme,
			setHeader: (factory: unknown) => {
				installed.header = factory;
			},
			setFooter: (factory: unknown) => {
				installed.footer = factory;
			},
			setStatus: (key: string, text?: string) => {
				statusCalls.push({ key, text });
				if (text === undefined) statuses.delete(key);
				else statuses.set(key, text);
			},
			setWidget: (key: string, content: unknown) => {
				widgetCalls.push({ key, content });
				widgets.set(key, content);
			},
			notify: (message: string, kind?: string) => {
				notifications.push(message);
				notices.push({ message, kind });
			},
			confirm: async (title: string, message: string) => {
				confirms.push({ title, message });
				return confirmResult;
			},
			select: async (_title: string, labels: string[] = []) => {
				selects.push(labels);
				return takeSelect();
			},
			editor: async (title: string, prefill?: string) => {
				editorCalls.push({ title, prefill });
				return takeEditor();
			},
			input: async () => options.input,
			getEditorText: () => "",
			setEditorText: (text: string) => {
				editorSets.push(text);
			},
			custom: async (factory: unknown) => {
				customCalls.push(factory as RecordedCustom);
				return customResult;
			},
		},
		executeTool: async (name: string, args: unknown) => {
			toolCalls.push({ name, args });
			const message = typeof executeError === "string" ? executeError : undefined;
			return {
				isError: executeError !== false,
				toolCall: { name, arguments: args },
				result: message
					? { content: [{ type: "text", text: message }], details: undefined }
					: { content: [], details: undefined },
			};
		},
		notices,
		statuses,
		widgets,
		widgetCalls,
		statusCalls,
		navigations,
		editorSets,
		selects,
		confirms,
		editorCalls,
		customCalls,
		installed,
	};

	if (options.extra) Object.assign(ctx, options.extra);

	return {
		ctx: ctx as unknown as ExtensionCommandContext,
		notifications,
		notices,
		statuses,
		widgets,
		widgetCalls,
		statusCalls,
		toolCalls,
		selects,
		confirms,
		navigations,
		editorSets,
		editorCalls,
		customCalls,
		installed,
		aborted: () => aborts,
		setConfirm: (value) => {
			confirmResult = value;
		},
		setSelect: (value) => {
			selectResult = value;
		},
		setEditor: (value) => {
			editorResult = value;
		},
		setCustom: (value) => {
			customResult = value;
		},
		setExecuteError: (value) => {
			executeError = value;
		},
	};
}
