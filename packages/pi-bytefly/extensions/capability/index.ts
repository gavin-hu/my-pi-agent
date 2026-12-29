/**
 * The capability gate: the one place a program-shaped call is refused, and a missing program is asked
 * about instead of being rewritten.
 *
 * Two surfaces can run a program — `bash`'s `command` and `job`'s `start` — so the
 * gate reads one field per tool and judges both with one function. That is also why this is a hook
 * rather than a shadowed `bash`: a shadow sees only calls to the tool named `bash`, while `job`
 * spawns through its own seam, `subagent` starts a child `pi`, and codemode and MCP calls
 * arrive nested. Every one of those is a `tool_call`, and only a hook sees all four.
 *
 * The rule is hard on programs and soft on substitution. Refusing `cat f.ts` to force `read` would put
 * a wall on every read, so what is refused is the *form* — code as an argument, a file written in
 * place, a program piped in from the network, a package run unpinned, or one of those inside a wrapper
 * — and "use the tool instead" is what the contract asks and what a refusal names. In the TUI the
 * first refusal opens one selector so the reader can allow the command once, allow fragments for
 * the session, or turn the gate off without remembering a command; headless runs keep the text
 * refusal.
 *
 * Two promises the hooks keep, both asserted by the suite: every sentence this extension puts in the
 * model's context is code-owned and built from the register, and the shell's own output is never
 * rewritten — the repair is appended after it.
 *
 * Routing rides the same hook set. A deferred or codemode tool's own guideline is invisible until
 * `tool_search` loads it, so `before_agent_start` writes its rule from `lib/host/routing.ts` into the
 * system prompt's rules until the tool is active; the first bash result per route tool whose command
 * a tool owns gets one advisory reminder after the output, never a block.
 */

import { realpathSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, sep } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { effectiveCwdOf } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { retainNewest } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { type RouteMatch, routeNudge, routeOf, routeRules } from "@gavin-hu/pi-bytefly/lib/host/routing.ts";
import { BASH_TOOL, JOB_TOOL, POWERSHELL_TOOL, TOOL_SEARCH_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { gateChoice, GATE_CHOICES } from "./dialog.ts";
import { type Failure, repair } from "./missing.ts";
import { refusal } from "./packet.ts";
import { contractText, environmentLine, hintFor } from "./register.ts";
import { bare, fragmentOf, segmentsOf, stripHeredocs, wordsOf } from "./shape.ts";

/** The custom type the injected index carries, so a stale copy can be pruned and a quotation kept. */
export const CAPABILITY_CONTEXT_TYPE = "capability-context";

/** The command's two words, besides asking for the state. */
const VERBS = ["on", "off", "snippets"] as const;

/** What the gate remembers for one session: whether it runs, and whether a fragment is allowed. */
interface State {
	gate: boolean;
	snippets: boolean;
	prompted: boolean;
}

/** The factory: it only registers. Every hook reads the state the command sets. */
export default function capability(pi: ExtensionAPI): void {
	if (!isExtensionEnabled("capability")) return;
	let state: State = { gate: true, snippets: false, prompted: false };
	/**
	 * The environment line, kept only while the answer is a commit-bearing repository: an unborn or
	 * non-git directory may become a repository mid-session, so those are asked again next turn.
	 */
	let envCache: { root: string; line: string } | undefined;
	/** Route tools already reminded this session, so a habit of bash git is answered once per tool. */
	const nudged = new Set<string>();
	const environmentFor = async (ctx: { cwd: string }): Promise<string> => {
		const root = effectiveCwdOf(ctx);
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
		state = { gate: true, snippets: false, prompted: false };
		envCache = undefined;
		nudged.clear();
	});

	pi.on("session_shutdown", () => {
		nudged.clear();
	});

	pi.on("tool_call", async (event, ctx) => {
		if (!state.gate || state.snippets) return undefined;
		const command = commandOf(event.toolName, event.input);
		if (command === undefined) return undefined;
		const workspace = effectiveCwdOf(ctx);
		const fragment = fragmentOf(command, { exists: existsIn(workspace), temporary: temporaryIn(workspace) });
		if (fragment === undefined) return undefined;
		// The tools this call can actually reach, read per call: a refusal names a reader only when the
		// session offers it, which is what makes the sentence true rather than a promise (`#1611`).
		const available = pi.getAllTools().map((tool) => tool.name);
		const reason = refusal(fragment, hintFor(fragment.source ?? fragment.quote), process.platform, available);
		if (!state.prompted && ctx.mode === "tui" && ctx.hasUI) {
			state = { ...state, prompted: true };
			const answer = await ctx.ui
				.select(`Capability gate — \`${fragment.quote}\``, [...GATE_CHOICES])
				.catch(() => undefined);
			const choice = gateChoice(answer);
			if (choice === "allow-once") return undefined;
			if (choice === "allow-session") {
				state = { ...state, snippets: true };
				return undefined;
			}
			if (choice === "gate-off") {
				state = { ...state, gate: false };
				return undefined;
			}
		}
		return { block: true, reason };
	});

	pi.on("tool_result", (event) => {
		// PowerShell's commands are not judged — its grammar is a second table, and this pack's is the
		// POSIX one — but its results are read, so a failure on Windows is answered like one here.
		const isShell = event.toolName === BASH_TOOL || event.toolName === POWERSHELL_TOOL;
		const isBackground = event.toolName === JOB_TOOL;
		if (!isShell && !isBackground) return undefined;
		const text = event.content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
		let exitCode = exitCodeOf(event.structuredContent);
		let isError = event.isError;
		if (isBackground) {
			// A background command reports its own exit in the job record; only its log tail is
			// shell output, and the record's non-zero exit is what marks a failure.
			const details = event.structuredContent as
				| {
						action?: unknown;
						job?: { exitCode?: unknown } | null;
				  }
				| undefined;
			const action = typeof details?.action === "string" ? details.action : "";
			if (action !== "logs") return undefined;
			const record = details?.job;
			if (typeof record?.exitCode !== "number") return undefined;
			exitCode = record.exitCode;
			isError = event.isError || record.exitCode !== 0;
		}
		const failure: Failure = { text, isError, exitCode };
		const answer = repair(failure, process.platform);
		const nudge = state.gate ? routedNudgeOf(event.toolName, event.input, nudged) : undefined;
		if (answer === undefined && nudge === undefined) return undefined;
		const body = answer?.text ?? text;
		const routed = nudge === undefined || body.includes(nudge) ? body : `${body.trimEnd()}\n\n${nudge}`;
		// `structuredContent` is returned unchanged: replaced `content` alone would drop it.
		return {
			content: [{ type: "text" as const, text: routed }],
			...(event.structuredContent === undefined ? {} : { structuredContent: event.structuredContent }),
		};
	});

	// The index is one message per session, so the model has the roster before it reaches for a shell.
	pi.on("before_agent_start", async (event, ctx) => {
		if (!state.gate) return undefined;
		const env = await environmentFor(ctx);
		const all = pi.getAllTools();
		const rules = routeRules({
			all,
			active: pi.getActiveTools(),
			hidden: event.systemPromptOptions.hiddenTools,
			toolSearch: all.some((tool) => tool.name === TOOL_SEARCH_TOOL),
		});
		if (rules.length > 0) {
			const existing = event.systemPromptOptions.promptGuidelines;
			const additions = rules.filter((rule) => !existing.includes(rule));
			if (additions.length > 0) event.systemPromptOptions.promptGuidelines = [...existing, ...additions];
		}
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

/** The first routed command in the bash call, so the result can carry one reminder. */
function routeOfCommand(command: string): RouteMatch | undefined {
	for (const segment of segmentsOf(stripHeredocs(command))) {
		const words = wordsOf(segment.text);
		const head = words[0];
		if (head === undefined) continue;
		const match = routeOf(bare(head), words.slice(1));
		if (match !== undefined) return match;
	}
	return undefined;
}

/** The reminder for one finished bash result, once per route tool per session. */
function routedNudgeOf(toolName: string, input: unknown, seen: Set<string>): string | undefined {
	if (toolName !== BASH_TOOL) return undefined;
	const command = commandOf(BASH_TOOL, input);
	if (command === undefined) return undefined;
	const match = routeOfCommand(command);
	if (match === undefined || seen.has(match.route.tool)) return undefined;
	seen.add(match.route.tool);
	return routeNudge(match);
}

/** The command a call would run, per tool: `bash`'s command and `job start`'s. */
export function commandOf(toolName: string, input: unknown): string | undefined {
	const fields = input as { command?: unknown; action?: unknown } | undefined;
	if (toolName !== BASH_TOOL && toolName !== JOB_TOOL) return undefined;
	if (toolName === BASH_TOOL) return typeof fields?.command === "string" ? fields.command : undefined;
	if (fields?.action !== "start") return undefined;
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

/** Case folding for path comparison, per platform. */
function foldPath(platform: NodeJS.Platform): (value: string) => string {
	return (value) => (platform === "win32" ? value.toLowerCase() : value);
}

/** The existing spelling of a path, or the path itself when it cannot be read yet. */
function realOr(path: string): string {
	try {
		return realpathSync(path);
	} catch {
		return path;
	}
}

/** Whether `path` is `root` or sits below it, after the given fold. */
function within(path: string, root: string, fold: (value: string) => string): boolean {
	const key = fold(path);
	const base = fold(root);
	return key === base || key.startsWith(`${base}${sep}`);
}

/** Temp roots on this platform: `tmpdir`, POSIX `/tmp`, and their resolved spellings. */
function tempRoots(platform: NodeJS.Platform): string[] {
	const fold = foldPath(platform);
	const candidates = [tmpdir(), ...(platform === "win32" ? [] : ["/tmp"])];
	const roots = new Set<string>();
	for (const candidate of candidates) {
		const resolved = fold(resolve(candidate));
		roots.add(resolved);
		roots.add(fold(realOr(resolved)));
	}
	return [...roots];
}

/**
 * Whether a script an interpreter names is a runnable file inside the checkout.
 *
 * A script in the tree is a program someone can review, and it is allowed. Anything outside the
 * resolved checkout, a symlink escaping it, or any path under a temporary root answers "no": the
 * temp script is the fragment with a detour, and a script outside the checkout is not the reviewed
 * file.
 *
 * The comparison is case-folded on Windows, whose paths are: `C:\USERS\…\Temp\x.py` is the same
 * directory as `%TEMP%`, and a byte comparison would let its spelling walk out of the rule.
 */
export function existsIn(cwd: string, platform: NodeJS.Platform = process.platform): (path: string) => boolean {
	const fold = foldPath(platform);
	const root = resolve(cwd);
	const realRoot = realOr(root);
	const temps = tempRoots(platform);
	return (path) => {
		if (path.startsWith("-") || path.trim() === "") return false;
		const full = resolve(root, path);
		if (!within(full, root, fold)) return false;
		if (temps.some((temp) => within(full, temp, fold))) return false;
		let real: string;
		try {
			if (!statSync(full).isFile()) return false;
			real = realpathSync(full);
		} catch {
			return false;
		}
		if (!within(real, realRoot, fold)) return false;
		if (temps.some((temp) => within(real, temp, fold))) return false;
		return true;
	};
}

/** Whether a path is under a temporary root, where shell output is not an in-place edit. */
export function temporaryIn(cwd: string, platform: NodeJS.Platform = process.platform): (path: string) => boolean {
	const fold = foldPath(platform);
	const root = resolve(cwd);
	const temps = tempRoots(platform);
	return (path) => {
		if (path.trim() === "") return false;
		const full = resolve(root, path);
		const real = realOr(full);
		return temps.some((temp) => within(full, temp, fold) || within(real, temp, fold));
	};
}
