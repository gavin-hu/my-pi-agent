/**
 * The capability gate: the session's one policy gate over effects, and the missing-program repair.
 *
 * Every tool call is composed through the shared policy stack — the capability profile mode plus any
 * active mode another extension contributes (plan mode collects through the same bus) — and answers
 * `allow`, `ask` or `deny`. The ask tier uses the policy kit's gate: one dialog per call, a yes that
 * lives for the session on the branch, and a fail-closed refusal with no UI.
 *
 * Routing rides the same hook set as advisory only: a deferred or codemode tool's guideline is
 * injected while its own rule cannot render, and the first bash result per route tool whose command a
 * tool owns gets one reminder after the output — never a block. A failed shell result whose program is
 * missing has the install line appended after the shell's own output, never rewritten.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { ENV_CAPABILITY_PROFILE, isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { retainNewest } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import {
	buildPolicyTable,
	collectPolicyContributions,
	collectPolicyModes,
	createAskGate,
	registerPolicyGate,
	stack,
	type AskGate,
	type PolicyTable,
	type Verdict,
} from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { type RouteMatch, routeNudge, routeOf, routeRules } from "@gavin-hu/pi-bytefly/lib/host/routing.ts";
import { collectSandboxBackend } from "@gavin-hu/pi-bytefly/lib/host/sandbox.ts";
import { BASH_TOOL, JOB_TOOL, POWERSHELL_TOOL, TOOL_SEARCH_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { effectiveCwdOf } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import {
	addCapabilityGrant,
	capabilityRepoRoot,
	grantForVerdict,
	loadCapabilityState,
	removeCapabilityGrant,
	type CapabilitySetting,
} from "./config.ts";
import { explainCommand, formatExplanation } from "./explain.ts";
import { type Failure, repair } from "./missing.ts";
import { capabilityMode, type CapabilityProfile, type CapabilityRule } from "./profile.ts";
import { contractText, environmentLine } from "./register.ts";
import { bare, segmentsOf, stripHeredocs, wordsOf } from "@gavin-hu/pi-bytefly/lib/host/shell.ts";

export { existsIn, temporaryIn } from "./shell/scope.ts";

/** The custom type the injected index carries, so a stale copy can be pruned and a quotation kept. */
export const CAPABILITY_CONTEXT_TYPE = "capability-context";

/** The custom entry a capability session yes is recorded in. */
export const CAPABILITY_ASK_ENTRY = "capability-ask";

/** The command's words, besides asking for the state. */
const VERBS = ["on", "off", "snippets", "status", "profile", "explain", "grants", "revoke"] as const;

/** What the gate remembers for one session: the profile and the legacy snippets toggle. */
interface State {
	profile: CapabilitySetting;
	snippets: boolean;
}

/** The factory: it only registers. Every hook reads the state the command sets. */
export default function capability(pi: ExtensionAPI): void {
	if (!isExtensionEnabled("capability")) return;
	let state: State = { profile: "workspace", snippets: false };
	/** The profile `/capability off` suspended, restored by `/capability on`. */
	let savedProfile: CapabilityProfile = "workspace";
	/**
	 * The environment line, kept only while the answer is a commit-bearing repository: an unborn or
	 * non-git directory may become a repository mid-session, so those are asked again next turn.
	 */
	let envCache: { root: string; line: string } | undefined;
	/** Route tools already reminded this session, so a habit of bash git is answered once per tool. */
	const nudged = new Set<string>();
	/** The policy table facets contribute at session start; base rows answer until then. */
	let policyTable: PolicyTable = buildPolicyTable();
	/** Effective rules loaded from bytefly.json: user rules, tightened project rules and repo grants. */
	let rules: CapabilityRule[] = [];
	/** User grants scoped to this repository, for listing and revoking. */
	let grants: CapabilityRule[] = [];
	let askGate: AskGate | undefined;
	let stopGate: (() => void) | undefined;
	let profileEnvSaved = false;
	let previousProfileEnv: string | undefined;
	let sessionActive = false;
	const publishProfile = (profile: CapabilitySetting): void => {
		if (!sessionActive) return;
		if (!profileEnvSaved) {
			previousProfileEnv = process.env[ENV_CAPABILITY_PROFILE];
			profileEnvSaved = true;
		}
		process.env[ENV_CAPABILITY_PROFILE] = profile;
	};
	const restoreProfileEnv = (): void => {
		if (!profileEnvSaved) return;
		if (previousProfileEnv === undefined) delete process.env[ENV_CAPABILITY_PROFILE];
		else process.env[ENV_CAPABILITY_PROFILE] = previousProfileEnv;
		profileEnvSaved = false;
	};
	const inheritedProfile = (): CapabilitySetting | undefined => {
		const raw = process.env[ENV_CAPABILITY_PROFILE]?.trim().toLowerCase();
		return raw === "workspace" || raw === "strict" || raw === "off" ? raw : undefined;
	};
	const refreshConfig = (root: string) => {
		const loaded = loadCapabilityState(root);
		rules = loaded.rules;
		grants = loaded.grants;
		return loaded;
	};
	const ask = (): AskGate =>
		(askGate ??= createAskGate(pi, {
			entry: CAPABILITY_ASK_ENTRY,
			title: askTitle,
			repository: {
				label: "Allow for this repository",
				allow: (verdict, ctx) => {
					const root = effectiveCwdOf(ctx);
					const grant = grantForVerdict(verdict, capabilityRepoRoot(root));
					if (grant === undefined) return false;
					addCapabilityGrant(grant);
					refreshConfig(root);
					ctx.ui.notify(`capability: allowed for this repository (${grant.ruleId ?? "grant"})`, "info");
					return true;
				},
			},
		}));
	const claimGate = (): void => {
		stopGate?.();
		stopGate = registerPolicyGate(pi, () => state.profile !== "off");
	};
	claimGate();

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

	pi.on("session_start", (_event, ctx) => {
		const cwd = (ctx as { cwd?: string } | undefined)?.cwd;
		const loaded = refreshConfig(cwd === undefined ? process.cwd() : effectiveCwdOf({ cwd }));
		const profile = inheritedProfile() ?? loaded.profile;
		state = { profile, snippets: false };
		savedProfile = profile === "off" ? "workspace" : profile;
		sessionActive = true;
		publishProfile(profile);
		envCache = undefined;
		nudged.clear();
		policyTable = buildPolicyTable(collectPolicyContributions(pi));
		askGate = undefined;
		claimGate();
	});

	pi.on("session_shutdown", () => {
		sessionActive = false;
		nudged.clear();
		stopGate?.();
		stopGate = undefined;
		askGate?.clear();
		restoreProfileEnv();
	});

	pi.on("tool_call", async (event, ctx) => {
		if (state.profile === "off") return undefined;
		const profileMode = capabilityMode({
			profile: state.profile,
			root: effectiveCwdOf(ctx),
			platform: process.platform,
			rules,
		});
		const policy = stack([...collectPolicyModes(pi), profileMode], {
			tools: (name) => pi.getAllTools().find((tool) => tool.name === name),
			table: policyTable,
		});
		const verdict = policy.verdict(event.toolName, event.input);
		if (verdict.tier === "allow") return undefined;
		if (verdict.tier === "deny") return { block: true, reason: `${verdict.prefix ?? ""}${verdict.why}` };
		const declined = await ask().allow(ctx, subjectOf(event.toolName, event.input), verdict);
		if (declined === undefined) return undefined;
		const hint = !ctx.hasUI && verdict.hint !== undefined ? `\n${verdict.hint}` : "";
		return { block: true, reason: `${verdict.prefix ?? ""}${declined}${hint}` };
	});

	pi.on("tool_result", (event) => {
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
		const nudge = state.profile !== "off" ? routedNudgeOf(event.toolName, event.input, nudged) : undefined;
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
		if (state.profile === "off") return undefined;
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
			message: {
				customType: CAPABILITY_CONTEXT_TYPE,
				content: `${contractText()}\n${env}\npolicy   ${state.profile}\nsandbox  ${collectSandboxBackend(pi) ?? "none"}`,
				display: false,
			},
		};
	});

	// `before_agent_start` injects one per session; a `/resume` replays the old ones, so keep the newest.
	pi.on("context", (event) => {
		const kept = retainNewest(event.messages, isCapabilityContext, { active: state.profile !== "off" });
		return kept ? { messages: kept } : undefined;
	});

	pi.registerCommand("capability", {
		description:
			"What this session can do: `/capability` prints the profile and index, `profile [workspace|strict|off]` changes it, `explain <command>` reads a command's effects, `grants` lists repository grants, `revoke <id>` removes one, and `on`/`off`/`snippets` stay as compatibility verbs.",
		getArgumentCompletions: (prefix) => {
			const text = prefix.trim().toLowerCase();
			if (text.includes(" ")) return null;
			const options = VERBS.filter((verb) => verb.startsWith(text));
			return options.length > 0 ? options.map((value) => ({ value, label: value })) : null;
		},
		handler: async (args, ctx) => {
			const text = args.trim();
			const space = text.search(/\s/);
			const verb = (space < 0 ? text : text.slice(0, space)).toLowerCase();
			const rest = space < 0 ? "" : text.slice(space + 1).trim();
			if (verb === "off") {
				if (state.profile !== "off") {
					savedProfile = state.profile;
					state = { ...state, profile: "off" };
					publishProfile("off");
				}
			} else if (verb === "on") {
				state = { ...state, profile: savedProfile };
				publishProfile(savedProfile);
			} else if (verb === "snippets") {
				state = { ...state, snippets: !state.snippets };
				ctx.ui.notify(
					`capability: \`snippets\` is a legacy no-op — shell forms are no longer blocked; use \`/capability profile\` or an allow answer.`,
					"warning",
				);
			} else if (verb === "profile") {
				const next = rest.toLowerCase();
				if (next === "workspace" || next === "strict" || next === "off") {
					if (next === "off") savedProfile = state.profile === "off" ? savedProfile : state.profile;
					state = { ...state, profile: next };
					publishProfile(next);
				} else {
					ctx.ui.notify(`\`/capability profile\` takes workspace, strict or off — not "${rest}".`, "warning");
					return;
				}
			} else if (verb === "explain") {
				if (rest === "") {
					ctx.ui.notify("`/capability explain` needs a command.", "warning");
					return;
				}
				const profile = state.profile === "off" ? "workspace" : state.profile;
				const explanation = explainCommand(rest, {
					profile,
					root: effectiveCwdOf(ctx),
					shell: process.platform === "win32" ? "powershell" : "posix",
					rules,
				});
				ctx.ui.notify(`${rest}\n${formatExplanation(explanation)}`, "info");
				return;
			} else if (verb === "grants") {
				const loaded = refreshConfig(effectiveCwdOf(ctx));
				if (loaded.grants.length === 0) {
					ctx.ui.notify("capability: no repository grants.", "info");
				} else {
					const lines = loaded.grants.map((grant) => `grant    ${grant.ruleId ?? "(no id)"}: ${JSON.stringify(grant)}`);
					ctx.ui.notify(lines.join("\n"), "info");
				}
				return;
			} else if (verb === "revoke") {
				if (rest === "") {
					ctx.ui.notify("`/capability revoke` needs a grant id.", "warning");
					return;
				}
				try {
					if (!removeCapabilityGrant(rest)) {
						ctx.ui.notify(`capability: no grant named "${rest}".`, "warning");
						return;
					}
					refreshConfig(effectiveCwdOf(ctx));
					ctx.ui.notify(`capability: revoked ${rest}.`, "info");
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error);
					ctx.ui.notify(`capability: could not revoke ${rest}: ${message}`, "warning");
				}
				return;
			} else if (verb !== "" && verb !== "status") {
				ctx.ui.notify(
					`\`/capability\` takes on, off, snippets, status, profile, explain, grants or revoke — not "${verb}".`,
					"warning",
				);
				return;
			}
			const how = `profile ${state.profile}, snippets ${state.snippets ? "allowed" : "refused"}`;
			const env = await environmentFor(ctx);
			const status = `${how}\n${env}\npolicy   ${state.profile}\nsandbox  ${collectSandboxBackend(pi) ?? "none"}`;
			const notice = state.profile === "off" ? status : `${status}\n\n${contractText()}`;
			ctx.ui.notify(notice, "info");
		},
	});
}

/** The dialog title: plan-mode asks keep planning's own wording; every other ask names the call. */
function askTitle(call: string, verdict: Verdict): string {
	return verdict.prefix?.includes("Plan mode") === true ? `Planning: ${call}` : `Allow ${call}?`;
}

/** What a call is called in the ask dialog: the tool, and its verb when it names one. */
function subjectOf(toolName: string, input: unknown): string {
	const action = (input as { action?: unknown } | undefined)?.action;
	return typeof action === "string" ? `${toolName} ${action}` : toolName;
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
