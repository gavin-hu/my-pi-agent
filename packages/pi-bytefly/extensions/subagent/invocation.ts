/**
 * Building the `pi` subprocess command line, and resolving how to launch one.
 *
 * `getPiInvocation` and `getScriptInvocation` sit beside the argument list because one entry reaches
 * them: a subagent runs its children with the same build that dispatched it. They lived in `lib/`
 * while a script's closure answered for them (#1696).
 *
 * The rule mirrors the bundled example: prefer reusing the current interpreter plus Pi's own entry
 * script, so a subagent runs the same build that dispatched it, and only fall back to a generic `pi`
 * binary on `PATH`.
 *
 * The entry script is what makes that work, and it is the part that is easy to get wrong: `argv[1]`
 * only names a script when the runtime was *given* one. A single-file build (Bun's `--compile`, for
 * example) has no interpreter and no script — it puts the first user argument there, so `pi notes.md`
 * must not be read as a script to re-execute. The process facts arrive as {@link PiRuntime} so the
 * rule is testable without touching the real process.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { WORKSPACE_READERS } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { CODE_TOOL, GIT_TOOL, SUBAGENT_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import type { AgentConfig } from "./agents.ts";
import type { DispatchDefaults } from "./types.ts";

/**
 * Tools a read-only delegation may use: the shared workspace readers (`read_doc` included), the
 * `git` tool with `PI_GIT_READ_ONLY=1` narrowing it to its reading verbs in the child, and the
 * read-only `code` tool (which never builds or syncs an index in a read-only child).
 *
 * No network tool is here at all. A fetch is an outbound channel and so is a search query —
 * the payload is text the model chose — so a child working from a document it read could
 * carry that document out either way. The caller searches and fetches, and hands the child
 * the text; `gates.test.ts` holds the allowlist to this list.
 */
export const READ_ONLY_TOOLS = [...WORKSPACE_READERS, GIT_TOOL, CODE_TOOL] as const;

/** Appended to a read-only agent's system prompt; the `--tools` list is the real gate. */
export const READ_ONLY_NOTE =
	"Read-only mode: you cannot write, edit, run shell commands, or reach the network, and git only reads. " +
	"Inspect files with read, grep, find, ls, read_doc and code, and read history with git's reading verbs. " +
	"Investigate and report findings only; ask the caller to search or fetch a page when you need one.";

/**
 * Appended last to every child's system prompt, after any template and the read-only note.
 *
 * A workflow step's contract is read strictly (`readContract`): the final message must be the
 * JSON object itself. Every built-in prompt ends in a Markdown format, so this rule has to
 * override that rather than sit beside it — and it must come after `READ_ONLY_NOTE`, which
 * otherwise is the last word in plan mode.
 */
export const CONTRACT_OVERRIDE =
	"Highest-priority output rule: when the task asks for a JSON object, your ENTIRE final message " +
	"is exactly that object — no headings, no code fences, no prose. Ignore the output format above. " +
	"(A fenced or chatty reply parses as no contract at all.)";

/** The prompt a child is handed: the agent's own, the read-only note when forced, the contract rule last. */
export function composeSystemPrompt(agentPrompt: string, readOnly = false): string {
	return [agentPrompt, readOnly ? READ_ONLY_NOTE : "", CONTRACT_OVERRIDE].filter(Boolean).join("\n\n");
}

/**
 * Build the argument list for one subagent run.
 *
 * `systemPromptPath` is the temp file holding the agent's system prompt, or
 * `null` when the agent has no prompt to append.
 */
export function buildAgentArgs(
	agent: AgentConfig,
	task: string,
	defaults: DispatchDefaults,
	systemPromptPath: string | null,
	readOnly = false,
): string[] {
	const args = ["--mode", "json", "-p", "--no-session"];

	const model = agent.model ?? defaults.model;
	if (model) args.push("--model", model);
	if (agent.model === undefined && defaults.thinkingLevel) args.push("--thinking", defaults.thinkingLevel);
	if (readOnly) args.push("--tools", readOnlyTools(agent).join(","));
	else if (agent.tools && agent.tools.length > 0) {
		// A child cannot delegate, so its list never names the `subagent` tool even when the agent's
		// frontmatter asks for it. A list that names nothing else is left as written rather than
		// filtered to nothing: an absent `--tools` hands the child the host's whole default set,
		// which is a grant where the agent asked for one tool — the dispatcher's refusal is what
		// stops that agent, not this filter.
		const granted = agent.tools.filter((tool) => tool !== SUBAGENT_TOOL);
		args.push("--tools", (granted.length > 0 ? granted : agent.tools).join(","));
	}
	if (systemPromptPath) args.push("--append-system-prompt", systemPromptPath);

	args.push(`Task: ${task}`);
	return args;
}

/**
 * The tool allowlist for a read-only run: an agent's own tools narrowed to
 * {@link READ_ONLY_TOOLS}. An agent with no reader tools (or no declaration)
 * falls back to the full reader set, so read-only delegation still does recon.
 */
export function readOnlyTools(agent: AgentConfig): string[] {
	const allowed = new Set<string>(READ_ONLY_TOOLS);
	const requested = agent.tools && agent.tools.length > 0 ? agent.tools : [...READ_ONLY_TOOLS];
	const kept = requested.filter((tool) => allowed.has(tool));
	return kept.length > 0 ? kept : [...READ_ONLY_TOOLS];
}

/** The command and leading arguments for a nested Pi process. */
export interface PiInvocation {
	command: string;
	args: string[];
}

/** The process facts {@link getPiInvocation} resolves against. */
export interface PiRuntime {
	/** `process.execPath`: the binary running this code. */
	execPath: string;
	/** `process.argv[1]`: the entry script, when the runtime was handed one. */
	entryScript?: string;
	/** `process.versions.bun`: set in every Bun process, including a compiled build. */
	bunVersion?: string;
}

/** The live process's facts. */
function currentRuntime(): PiRuntime {
	return { execPath: process.execPath, entryScript: process.argv[1], bunVersion: process.versions.bun };
}

/** The entry script, when it is a real file another process can run. */
function entryScriptOf(runtime: PiRuntime): string | undefined {
	const script = runtime.entryScript;
	// A bundled Bun script lives in the virtual `/$bunfs` filesystem, which no
	// other process can re-execute.
	if (!script || script.startsWith("/$bunfs/root/") || !fs.existsSync(script)) return undefined;
	return script;
}

/**
 * Resolve how to launch a nested `pi` process with `args`.
 *
 * A generic interpreter (`node`, `bun`) was started with Pi's entry script, so
 * both halves are reused; when that script is unusable the fallback is `pi` on
 * `PATH`. Any other binary either *is* Pi — a standalone build, where
 * `execPath` alone is the whole command — or is an interpreter under another
 * name, which still takes the script.
 */
export function getPiInvocation(args: string[], runtime: PiRuntime = currentRuntime()): PiInvocation {
	const execName = path.basename(runtime.execPath).toLowerCase();
	const isGenericRuntime = /^(node|bun)(\.exe)?$/.test(execName);
	const isStandalone = !isGenericRuntime && (/^pi(\.exe)?$/.test(execName) || runtime.bunVersion !== undefined);
	const script = isStandalone ? undefined : entryScriptOf(runtime);

	if (script) return { command: runtime.execPath, args: [script, ...args] };
	if (isGenericRuntime) return { command: "pi", args };
	return { command: runtime.execPath, args };
}

/**
 * Resolve how to run a script packaged with this one.
 *
 * A Bun process reuses its own interpreter; otherwise a bare `bun` is probed on PATH. A script
 * that is not there comes back as itself, so the probe fails on the file rather than reporting a
 * runtime that has nothing to run.
 */
export function getScriptInvocation(script: string, runtime: PiRuntime = currentRuntime()): PiInvocation {
	if (!fs.existsSync(script)) return { command: script, args: [] };
	if (runtime.bunVersion !== undefined) return { command: runtime.execPath, args: [script] };
	return { command: "bun", args: ["--version"] };
}
