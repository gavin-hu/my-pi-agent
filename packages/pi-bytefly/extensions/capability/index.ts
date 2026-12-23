/**
 * The capability gate: the one place a program-shaped call is refused, and a missing program is asked
 * about instead of being rewritten.
 *
 * Three surfaces can run a program — `bash`'s `command`, `job`'s `start`, and `watch`'s `add` — so the
 * gate reads one field per tool and judges all three with one function. That is also why this is a hook
 * rather than a shadowed `bash`: a shadow sees only calls to the tool named `bash`, while `job` and
 * `watch` spawn through their own seam, `subagent` starts a child `pi`, and codemode and MCP calls
 * arrive nested. Every one of those is a `tool_call`, and only a hook sees five of five.
 *
 * The rule is hard on programs and soft on substitution. Refusing `cat f.ts` to force `read` would put
 * a wall on every read, so what is refused is the *form* — code as an argument, a file written in
 * place, a program piped in from the network, a package run unpinned, or one of those inside a wrapper
 * — and "use the tool instead" is what the contract asks and what a refusal names.
 *
 * Two promises the hooks keep, both asserted by the suite: every sentence this extension puts in the
 * model's context is code-owned and built from the register, and the shell's own output is never
 * rewritten — the repair is appended after it.
 */

import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, sep } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled, resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { retainNewest } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { BASH_TOOL, JOB_TOOL, POWERSHELL_TOOL, WATCH_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { type Failure, repair } from "./missing.ts";
import { refusal } from "./packet.ts";
import { contractText, environmentLine, hintFor } from "./register.ts";
import { fragmentOf } from "./shape.ts";

/** The custom type the injected index carries, so a stale copy can be pruned and a quotation kept. */
export const CAPABILITY_CONTEXT_TYPE = "capability-context";

/** The command's two words, besides asking for the state. */
const VERBS = ["on", "off", "snippets"] as const;

/** What the gate remembers for one session: whether it runs, and whether a fragment is allowed. */
interface State {
	gate: boolean;
	snippets: boolean;
}

/** The factory: it only registers. Every hook reads the state the command sets. */
export default function capability(pi: ExtensionAPI): void {
	if (!isExtensionEnabled("capability")) return;
	let state: State = { gate: true, snippets: false };
	/**
	 * The environment line, kept only while the answer is a commit-bearing repository: an unborn or
	 * non-git directory may become a repository mid-session, so those are asked again next turn.
	 */
	let envCache: { root: string; line: string } | undefined;
	const environmentFor = async (ctx: { cwd: string }): Promise<string> => {
		const root = resolveEffectiveCwd(ctx.cwd);
		if (envCache !== undefined && envCache.root === root) return envCache.line;
		try {
			const { repoStateFor } = await import("@gavin-hu/pi-bytefly/lib/host/git/read.ts");
			const found = await repoStateFor(pi, root);
			const line = environmentLine(found);
			envCache = found.kind === "repo" ? { root, line } : undefined;
			return line;
		} catch {
			return "env      unknown";
		}
	};

	pi.on("session_start", () => {
		state = { gate: true, snippets: false };
		envCache = undefined;
	});

	pi.on("tool_call", (event, ctx) => {
		if (!state.gate || state.snippets) return undefined;
		const command = commandOf(event.toolName, event.input);
		if (command === undefined) return undefined;
		const fragment = fragmentOf(command, { exists: existsIn(ctx.cwd) });
		if (fragment === undefined) return undefined;
		// The tools this call can actually reach, read per call: a refusal names a reader only when the
		// session offers it, which is what makes the sentence true rather than a promise (`#1611`).
		const available = pi.getAllTools().map((tool) => tool.name);
		return { block: true, reason: refusal(fragment, hintFor(command), process.platform, available) };
	});

	pi.on("tool_result", (event) => {
		// PowerShell's commands are not judged — its grammar is a second table, and this pack's is the
		// POSIX one — but its results are read, so a failure on Windows is answered like one here.
		const isShell = event.toolName === BASH_TOOL || event.toolName === POWERSHELL_TOOL;
		const isBackground = event.toolName === JOB_TOOL || event.toolName === WATCH_TOOL;
		if (!isShell && !isBackground) return undefined;
		const text = event.content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
		let exitCode = exitCodeOf(event.structuredContent);
		let isError = event.isError;
		if (isBackground) {
			// A background command reports its own exit in the job/watcher record; only its log or
			// match tail is shell output, and the record's non-zero exit is what marks a failure.
			const details = event.structuredContent as
				| {
						action?: unknown;
						job?: { exitCode?: unknown } | null;
						watch?: { exitCode?: unknown } | null;
				  }
				| undefined;
			const action = typeof details?.action === "string" ? details.action : "";
			const readsOutput = action === "logs" || (event.toolName === WATCH_TOOL && action === "matches");
			if (!readsOutput) return undefined;
			const record = event.toolName === JOB_TOOL ? details?.job : details?.watch;
			if (typeof record?.exitCode !== "number") return undefined;
			exitCode = record.exitCode;
			isError = event.isError || record.exitCode !== 0;
		}
		const failure: Failure = { text, isError, exitCode };
		const answer = repair(failure, process.platform);
		if (answer === undefined) return undefined;
		// `structuredContent` is returned unchanged: replaced `content` alone would drop it.
		return {
			content: [{ type: "text" as const, text: answer.text }],
			...(event.structuredContent === undefined ? {} : { structuredContent: event.structuredContent }),
		};
	});

	// The index is one message per session, so the model has the roster before it reaches for a shell.
	pi.on("before_agent_start", async (_event, ctx) => {
		if (!state.gate) return undefined;
		const env = await environmentFor(ctx);
		return {
			message: { customType: CAPABILITY_CONTEXT_TYPE, content: `${contractText()}\n${env}`, display: false },
		};
	});

	// `before_agent_start` injects one per session; a `/resume` replays the old ones, so keep the newest.
	pi.on("context", (event) => {
		const kept = retainNewest(event.messages, isCapabilityContext, { active: state.gate });
		return kept ? { messages: kept } : undefined;
	});

	pi.registerCommand("capability", {
		description:
			"What this session can do, and the gate that keeps the model on it: `/capability` prints the index, `on` and `off` move the gate, `snippets` allows a shell fragment for the rest of the session.",
		getArgumentCompletions: (prefix) => {
			const text = prefix.trim().toLowerCase();
			if (text.includes(" ")) return null;
			const options = VERBS.filter((verb) => verb.startsWith(text));
			return options.length > 0 ? options.map((value) => ({ value, label: value })) : null;
		},
		handler: async (args, ctx) => {
			const verb = args.trim().toLowerCase();
			if (verb === "off") state = { ...state, gate: false };
			else if (verb === "on") state = { ...state, gate: true };
			else if (verb === "snippets") state = { ...state, snippets: !state.snippets };
			else if (verb !== "") {
				ctx.ui.notify(`\`/capability\` takes on, off or snippets — not "${verb}".`, "warning");
				return;
			}
			const how = `gate ${state.gate ? "on" : "off"}, snippets ${state.snippets ? "allowed" : "refused"}`;
			const env = await environmentFor(ctx);
			const text = state.gate ? `${how}\n${env}\n\n${contractText()}` : `${how}\n${env}`;
			ctx.ui.notify(text, "info");
		},
	});
}

/** The command a call would run, per tool: `bash`'s command, and the two that start one. */
export function commandOf(toolName: string, input: unknown): string | undefined {
	const fields = input as { command?: unknown; action?: unknown } | undefined;
	if (toolName !== BASH_TOOL && toolName !== JOB_TOOL && toolName !== WATCH_TOOL) return undefined;
	if (toolName === BASH_TOOL) return typeof fields?.command === "string" ? fields.command : undefined;
	const starts = toolName === JOB_TOOL ? "start" : "add";
	if (fields?.action !== starts) return undefined;
	return typeof fields.command === "string" ? fields.command : undefined;
}

/** Whether the message is the index this extension injects, by custom type rather than by its text. */
export function isCapabilityContext(message: unknown): boolean {
	return (
		typeof message === "object" &&
		message !== null &&
		(message as { customType?: unknown }).customType === CAPABILITY_CONTEXT_TYPE
	);
}

/** `structuredContent.exit_code`, when the host reports one. */
function exitCodeOf(structured: unknown): number | undefined {
	const code = (structured as { exit_code?: unknown } | undefined)?.exit_code;
	return typeof code === "number" ? code : undefined;
}

/**
 * Whether a script an interpreter names exists in the checkout.
 *
 * A script in the tree is a program someone can review, and it is allowed. The same script in the
 * temporary directory is the fragment with a detour: it exists, and it is still the thing this gate
 * exists to refuse, so the temporary directory answers "no".
 *
 * The comparison is case-folded on Windows, whose paths are: `C:\USERS\…\Temp\x.py` is the same
 * directory as `%TEMP%`, and a byte comparison would let its spelling walk out of the rule.
 */
export function existsIn(cwd: string, platform: NodeJS.Platform = process.platform): (path: string) => boolean {
	const fold = (value: string): string => (platform === "win32" ? value.toLowerCase() : value);
	const temp = fold(tmpdir());
	return (path) => {
		if (path.startsWith("-")) return false;
		const full = resolve(cwd, path);
		const key = fold(full);
		if (key === temp || key.startsWith(`${temp}${sep}`)) return false;
		return existsSync(full);
	};
}
