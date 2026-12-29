/**
 * file-open — open files and directories in the OS-native app.
 *
 * Registers the `/open` command and the `open_path` tool. The tool is
 * `deferred`-exposed, so `tool_search` (or a codemode script) can open or reveal
 * a path without adding it to every request. Nothing is held between calls, so
 * there is no other session lifecycle to manage.
 *
 * Load with:  pi --extension ./extensions/file-open
 */

import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { effectiveCwdOf, resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { routeRule } from "@gavin-hu/pi-bytefly/lib/host/routing.ts";
import { ensureDeferredToolSearch } from "@gavin-hu/pi-bytefly/lib/host/tool-search.ts";
import { failedResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import {
	callLine,
	messageText,
	rejectionLine,
	reuseLines,
	textRows,
	toolDetails,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import type { OpenMode } from "./open.ts";
import { OpenPathParams, OpenPathToolOutput, TOOL_NAME, type OpenPathArgs, type OpenPathResult } from "./schema.ts";

/** The path a call asked for, when its arguments carry one. */
function pathOf(args: unknown): string {
	if (typeof args !== "object" || args === null) return "";
	const path = (args as { path?: unknown }).path;
	return typeof path === "string" ? path : "";
}

/**
 * The one row a finished call earns, or nothing at all.
 *
 * The mode and the resolution are the two facts a call line cannot carry — it shows what the caller
 * typed, before anything was resolved — so each is drawn only where it is news: `reveal` always,
 * because the tool's label reads `Open` for both, and the target only when it differs from the
 * argument. An absolute `path` under `open` draws no body at all, because the call line already
 * answered; a row that restates the row above it is the noise the design system forbids.
 */
function verdictRow(theme: Theme, details: OpenPathResult, args: unknown): string {
	const resolved = details.target !== pathOf(args);
	const parts: string[] = [];
	if (details.reveal) parts.push("Revealed");
	else if (resolved) parts.push("Opened");
	if (resolved) parts.push(sanitizeLine(details.target));
	return parts.length === 0 ? "" : paint(theme, "ok", parts.join(" "));
}

export interface FileOpenDeps {
	/** Override the OS launcher (tests). */
	open?: typeof import("./open.ts").openTarget;
}

export default function fileOpen(pi: ExtensionAPI, deps: FileOpenDeps = {}): void {
	if (!isExtensionEnabled("file-open")) return;

	/**
	 * Resolve `raw` against the effective root and hand it to the native
	 * handler. A start failure, or a non-zero exit where the platform reports
	 * one, goes through `ctx.ui.notify` because the handler runs detached; the
	 * target is returned for the caller's message.
	 *
	 * The module that spawns loads on the first call: opening a path is a call-time surface,
	 * and the OS launcher it shares with the browser pages is weight a session that never
	 * opens a file should not pay at registration.
	 */
	const launch = async (
		mode: OpenMode,
		raw: string,
		ctx: ExtensionContext,
		options: { mention?: boolean } = {},
	): Promise<string> => {
		const { openTarget, resolveTarget } = await import("./open.ts");
		const root = effectiveCwdOf(ctx);
		const target = resolveTarget(root, raw, options);
		await (deps.open ?? openTarget)(mode, target, {
			onError: (error) => ctx.ui.notify(`Could not open ${target}: ${error.message}`, "error"),
		});
		return target;
	};

	pi.registerTool({
		name: TOOL_NAME,
		label: "Open",
		description:
			"Open a file or directory in the OS-native application, or reveal it in the file manager " +
			"(on Linux, opens its parent folder).",
		promptSnippet: "Open or reveal a path in the OS-native app.",
		promptGuidelines: [routeRule(TOOL_NAME), "Do not use open_path to read file contents; use the read tool for that."],
		parameters: OpenPathParams,
		outputSchema: OpenPathToolOutput,
		exposure: "deferred",
		// `readOnlyHint: false` even though opening a path writes nothing: the
		// tool launches an external application, and plan mode allows tools by
		// this hint, so opening must stay behind the normal policy. That is a
		// permission fact, not ordering: each call is its own OS process, so no
		// `executionMode`.
		annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },

		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			const args = params as OpenPathArgs;
			const mode: OpenMode = args.reveal ? "reveal" : "open";
			try {
				const target = await launch(mode, args.path, ctx, { mention: false });
				const result: OpenPathResult = { target, reveal: mode === "reveal" };
				return {
					content: [{ type: "text", text: `${mode === "reveal" ? "Revealed" : "Opened"} ${target}` }],
					details: result,
					structuredContent: result,
				};
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				return failedResult(`Error: ${message}`, { error: message }, { error: message });
			}
		},

		/**
		 * The argument the caller typed, and nothing else: the resolved path is not known until the OS
		 * launcher answers, so it is the result's fact to keep or to drop.
		 */
		renderCall(args, theme, context) {
			const path = pathOf(args);
			// `middle`: a path's tail is its identity, so a narrow terminal loses the directory first.
			return callLine(theme, context.lastComponent, TOOL_NAME, context.argsComplete ? path : "…", "middle");
		},

		renderResult(result, options, theme, context) {
			if (result.isError) {
				return reuseLines(context.lastComponent, textRows(rejectionLine(theme, result, options.expanded)));
			}
			const details = toolDetails<OpenPathResult>(result.details);
			// A rejection whose reason is the message, or a result from a build that wrote no details:
			// the sentence is the whole record, drawn the way the fallback drew it.
			if (details === undefined) {
				const line = paint(theme, "toolOutput", sanitizeLine(messageText(result)));
				return reuseLines(context.lastComponent, line === "" ? [] : [{ text: line }]);
			}
			const row = verdictRow(theme, details, context.args);
			// `middle`: a long target's tail (the filename) is its identity.
			return reuseLines(context.lastComponent, row === "" ? [] : [{ text: row, clip: "middle" }]);
		},
	});

	pi.registerCommand("open", {
		description: "Open a file or directory in the native app (/open . or /open -r src)",
		getArgumentCompletions: async (prefix) => {
			const text = prefix.trimStart();
			// The flag is completed on its own; once it is spent, the path is listed from the
			// root the handler will resolve against, which is the worktree when the session
			// is isolated. The cross-extension seam gives no context here, so the root comes
			// from the environment the worktree extension publishes.
			const flag = /^-r\b\s*/.exec(text);
			if (text.startsWith("-") && !flag) {
				const items = ["-r"].filter((option) => option.startsWith(text));
				return items.length > 0
					? items.map((value) => ({ value: `${value} `, label: "reveal in file manager" }))
					: null;
			}
			const rest = flag ? text.slice(flag[0].length) : text;
			// Loaded on the first completion: listing a directory is a call-time surface, and an
			// entry's registration graph pays for every module it holds statically.
			const { completePaths } = await import("./completions.ts");
			const items = completePaths(resolveEffectiveCwd(process.cwd()), rest);
			if (items.length === 0) return null;
			// A completion writes the whole argument, so a spent flag is put back in front of it.
			return items.map((item) => ({ ...item, value: `${flag ? "-r " : ""}${item.value}` }));
		},
		handler: async (args, ctx) => {
			const trimmed = args.trim();
			const reveal = /^-r\b/.test(trimmed);
			const rest = trimmed.replace(/^-r\b\s*/, "").trim();
			try {
				const target = await launch(reveal ? "reveal" : "open", rest, ctx);
				ctx.ui.notify(`${reveal ? "Revealing" : "Opening"} ${target}`, "info");
			} catch (error) {
				ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
			}
		},
	});

	pi.on("session_start", () => ensureDeferredToolSearch(pi));
}
