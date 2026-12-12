/**
 * Load-time overrides for the path-taking built-in tools.
 *
 * Pi builds the built-in tools once, bound to the session cwd, and there is no
 * API to rebuild them. Extensions may override a built-in by registering a tool
 * with the same name, but only at load time (first registration per name wins).
 *
 * Every built-in resolves paths with `ctx?.cwd || cwd`, so we register a
 * same-named wrapper that re-runs the real built-in definition with a context
 * whose `cwd` is the active worktree root. The model keeps seeing relative
 * paths; the effective root changes per call.
 *
 * Enforcement (refusing paths outside the worktree) lives in `guard.ts` and is
 * applied centrally from the `tool_call` handler, so nested calls are covered
 * too.
 */

import type {
	AgentToolResult,
	ExtensionAPI,
	ExtensionToolContext,
	ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import {
	createBashToolDefinition,
	createEditToolDefinition,
	createFindToolDefinition,
	createGrepToolDefinition,
	createLsToolDefinition,
	createReadToolDefinition,
	createWriteToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { realPathOfNearest } from "@gavin-hu/pi-bytefly/lib/host/real-path.ts";

export const ROOT_TOOL_NAMES = ["read", "write", "edit", "bash", "grep", "find", "ls"] as const;
export type RootToolName = (typeof ROOT_TOOL_NAMES)[number];

/**
 * A built-in tool definition, as the seven factories return it.
 *
 * Pi's own three defaults, spelled out rather than left implicit: `renderCall`'s arguments
 * are contravariant in the parameter schema and its context in the detail type, so the
 * seven concrete definitions do not widen to one `ToolDefinition<TSchema, unknown, ...>`
 * — and neither does the test seam that replaces them with a stub. Erasing all three is
 * the only alias that accepts both, which is what makes this line Pi's escape hatch
 * rather than a missing type.
 */
type BuiltinToolDef = ToolDefinition<any, any, any>;

export interface FactoryOptions {
	read?: { autoResizeImages?: boolean };
	bash?: { commandPrefix?: string; shellPath?: string };
}

function createBuiltin(name: RootToolName, cwd: string, options: FactoryOptions): BuiltinToolDef {
	switch (name) {
		case "read":
			return createReadToolDefinition(cwd, options.read);
		case "write":
			return createWriteToolDefinition(cwd);
		case "edit":
			return createEditToolDefinition(cwd);
		case "bash":
			return createBashToolDefinition(cwd, options.bash);
		case "grep":
			return createGrepToolDefinition(cwd);
		case "find":
			return createFindToolDefinition(cwd);
		case "ls":
			return createLsToolDefinition(cwd);
	}
}

/** Host built-in factory. Injectable so tests avoid `mock.module`. */
export type BuiltinFactory = (name: RootToolName, cwd: string, options: FactoryOptions) => BuiltinToolDef;

export interface RootToolDeps {
	/** Override the host built-in factories. Tests inject a stub definition. */
	createBuiltin?: BuiltinFactory;
}

/**
 * Replace the `cwd` the built-in tool sees, without disturbing any other
 * context field (getters, executeTool, tools). A Proxy delegates everything
 * else to the original context.
 */
function withCwd(ctx: ExtensionToolContext, cwd: string): ExtensionToolContext {
	return new Proxy(ctx, {
		get(target, property, receiver) {
			if (property === "cwd") return cwd;
			return Reflect.get(target, property, receiver);
		},
	});
}

function toolOptions(pi: ExtensionAPI): FactoryOptions {
	const settings = pi.getSettings();
	return {
		read: { autoResizeImages: settings.images?.autoResize ?? true },
		bash: { commandPrefix: settings.shellCommandPrefix, shellPath: settings.shellPath },
	};
}

export interface RootToolHost {
	/** Root every path-taking tool resolves against. */
	getRoot(): string;
	/** Names not to override, for example a tool owned by another extension. */
	getSkipOverrides(): string[];
}

/**
 * Register same-named overrides for every built-in path-taking tool.
 * Should be called once from the extension factory.
 */
export function registerRootTools(pi: ExtensionAPI, host: RootToolHost, deps: RootToolDeps = {}): void {
	const create = deps.createBuiltin ?? createBuiltin;
	let skip = new Set<string>();
	try {
		skip = new Set(host.getSkipOverrides());
	} catch {
		// Config is not readable yet; override everything.
	}

	for (const name of ROOT_TOOL_NAMES) {
		if (skip.has(name)) continue;
		const template = create(name, process.cwd(), {});

		pi.registerTool({
			// Spread the real built-in so we keep everything that is not the
			// execution binding: renderers (`renderCall`/`renderResult`/
			// `renderShell`), `prepareArguments` (edit arg normalization), and
			// any future metadata. Only `execute` is replaced below.
			...template,
			// The built-in registration stays responsible for activation; a
			// defaultActive override would re-enable tools a user disabled.
			defaultActive: false,
			async execute(toolCallId, params, signal, onUpdate, ctx) {
				const root = host.getRoot();
				const definition = create(name, root, toolOptions(pi));
				return (await definition.execute(
					toolCallId,
					params,
					signal,
					onUpdate,
					withCwd(ctx, root),
				)) as AgentToolResult<unknown>;
			},
		});
	}
}

/**
 * Find overridden tools that did not take effect, so their behavior is not
 * re-rooted into the worktree. Pi keeps the first registration per tool name
 * and refuses an extension that duplicates another extension's tool, so a
 * non-builtin source that is not us is unexpected but reported anyway.
 *
 * `self` is the extension entry file: Pi records it as the source of every
 * tool the extension registers, so it must be passed by `index.ts` rather than
 * derived from this module's own location.
 */
export function findInactiveOverrides(pi: ExtensionAPI, self: string | undefined): string[] {
	const inactive: string[] = [];
	for (const name of ROOT_TOOL_NAMES) {
		const info = pi.getAllTools().find((entry) => entry.name === name);
		if (!info) continue;
		const path = info.sourceInfo?.path;
		const isOurs = path && !path.startsWith("builtin:") && (!self || realPathOfNearest(path) === self);
		if (!isOurs) inactive.push(name);
	}
	return inactive;
}
