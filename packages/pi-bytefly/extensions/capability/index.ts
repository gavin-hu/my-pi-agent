/**
 * The capability gate: the session's one policy gate over effects, open or closed by the profile.
 *
 * Every tool call is composed through the shared policy stack — the capability profile mode plus any
 * active mode another extension contributes (plan mode collects through the same bus) — and answers
 * `allow`, `ask` or `deny`. The ask tier uses the policy kit's gate: one dialog per call, a yes that
 * lives for the session on the branch, and a fail-closed refusal with no UI. The profile the user
 * chose rides the branch as a custom entry, so `/resume` and `/tree` follow it, while `process.env`
 * is only the derived value a child session inherits. The session's prompt carries this extension's
 * brief, retained to its newest copy; advisory tool guidance lives in `tool-guide`.
 */

import { createHash } from "node:crypto";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { sanitizeLine, stripControlChars } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { ENV_CAPABILITY_PROFILE, isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { retainNewest } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { preferredShell } from "@gavin-hu/pi-bytefly/lib/host/platform.ts";
import {
	ASK_REPO_CHOICE,
	allowedKeys,
	buildPolicyTable,
	collectPolicyContributions,
	collectPolicyModes,
	createAskGate,
	deniedKeys,
	registerPolicyGate,
	stack,
	type AskGate,
	type PolicyTable,
	type ToolInfo,
	type Verdict,
} from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { collectSandboxBackend } from "@gavin-hu/pi-bytefly/lib/host/sandbox.ts";
import {
	BASH_TOOL,
	EDIT_TOOL,
	JOB_TOOL,
	POWERSHELL_TOOL,
	WRITE_TOOL,
} from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { effectiveCwdOf } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { createEnvironmentSource, modelBrief, statusBrief, type CapabilityBrief } from "./brief.ts";
import {
	addCapabilityDenial,
	addCapabilityGrant,
	capabilityRepoRoot,
	denialForVerdict,
	grantForVerdict,
	loadCapabilityState,
	removeCapabilityDenial,
	removeCapabilityGrant,
	type CapabilitySetting,
} from "./config.ts";
import { decisionLine, decisionRecords, resolveDecision } from "./decisions.ts";
import { explainCommand, formatExplanation } from "./explain.ts";
import { capabilityMode, type CapabilityProfile, type CapabilityRule } from "./profile.ts";
import { restorableIn } from "./shell/restorable.ts";
import { existsIn, protectedIn, scopeResolver, temporaryIn } from "./shell/scope.ts";

export { existsIn, temporaryIn };

/** The custom type the injected index carries, so a stale copy can be pruned and a quotation kept. */
export const CAPABILITY_CONTEXT_TYPE = "capability-context";

/** The custom entry a capability session yes is recorded in. */
export const CAPABILITY_ASK_ENTRY = "capability-ask";

/** The custom entry the person's chosen profile is recorded in, so the branch carries the setting. */
export const CAPABILITY_PROFILE_ENTRY = "capability-profile";

/** The command's words, besides asking for the state. */
const VERBS = ["on", "off", "status", "profile", "explain", "grants", "revoke", "pending", "approve"] as const;

/** One headless ask recorded so a later `/capability approve` can answer it. */
interface PendingAsk {
	id: string;
	subject: string;
	why: string;
	key?: string;
	selector?: Readonly<Record<string, unknown>>;
	prefix?: string;
}

const PROFILE_SETTINGS: ReadonlySet<string> = new Set(["workspace", "strict", "off"]);

interface BranchProfile {
	profile: CapabilitySetting;
	/** The last non-off setting on the branch, which `/capability on` restores. */
	saved?: CapabilityProfile;
}

/** Replay a branch's profile entries: the last valid entry wins, malformed entries are skipped. */
function branchProfileOf(entries: readonly unknown[]): BranchProfile | undefined {
	let profile: CapabilitySetting | undefined;
	let saved: CapabilityProfile | undefined;
	for (const raw of entries) {
		if (typeof raw !== "object" || raw === null) continue;
		const entry = raw as { type?: unknown; customType?: unknown; data?: unknown };
		if (entry.type !== "custom" || entry.customType !== CAPABILITY_PROFILE_ENTRY) continue;
		const value = (entry.data as { profile?: unknown } | undefined)?.profile;
		if (typeof value !== "string" || !PROFILE_SETTINGS.has(value)) continue;
		profile = value as CapabilitySetting;
		if (value !== "off") saved = value as CapabilityProfile;
	}
	if (profile === undefined) return undefined;
	return saved === undefined ? { profile } : { profile, saved };
}

/** The factory: it only registers. Every hook reads the state the command sets. */
export default function capability(pi: ExtensionAPI): void {
	if (!isExtensionEnabled("capability")) return;
	/** The effective session setting: a profile or `off`. */
	let profile: CapabilitySetting = "workspace";
	/** The profile `/capability off` suspended, restored by `/capability on`. */
	let savedProfile: CapabilityProfile = "workspace";
	/** The session's default setting, used when the branch carries no profile entry. */
	let baseProfile: CapabilitySetting = "workspace";
	const environment = createEnvironmentSource(pi);
	/** The policy table facets contribute at session start; base rows answer until then. */
	let policyTable: PolicyTable = buildPolicyTable();
	/** Effective rules loaded from bytefly.json: user rules, tightened project rules and repo grants. */
	let rules: CapabilityRule[] = [];
	/** Malformed config entries dropped while reading, shown by `/capability status`. */
	let rejected: string[] = [];
	/** Whether an untrusted project's `.pi/bytefly.json` existed and was ignored. */
	let projectIgnored = false;
	let askGate: AskGate | undefined;
	let stopGate: (() => void) | undefined;
	let profileEnvSaved = false;
	let previousProfileEnv: string | undefined;
	let sessionActive = false;
	/** Headless asks waiting for `/capability approve`, cleared on session start and shutdown. */
	let pending: PendingAsk[] = [];
	const sessionPaths = (root: string) => {
		const repoRoot = capabilityRepoRoot(root);
		const platform = process.platform;
		return {
			root,
			repoRoot,
			scope: scopeResolver({ root, repoRoot, platform }),
			exists: existsIn(root, platform),
			repoExists: existsIn(repoRoot, platform, repoRoot),
			isProtected: protectedIn({ root, repoRoot, platform, agentDir: getAgentDir() }),
			restorable: restorableIn({ root, platform }),
		};
	};
	/** The session's scope resolver and script check, cached until its root changes. */
	let cachedPaths: ReturnType<typeof sessionPaths> | undefined;
	const pathsFor = (root: string) => {
		if (cachedPaths !== undefined && cachedPaths.root === root) return cachedPaths;
		cachedPaths = sessionPaths(root);
		return cachedPaths;
	};
	/** The profile mode reused while profile, root, rules and paths are the same. */
	let cachedMode:
		| {
				profile: CapabilityProfile;
				root: string;
				rules: CapabilityRule[];
				paths: ReturnType<typeof sessionPaths>;
				mode: ReturnType<typeof capabilityMode>;
		  }
		| undefined;
	const modeFor = (active: CapabilityProfile, root: string, paths: ReturnType<typeof sessionPaths>) => {
		if (
			cachedMode !== undefined &&
			cachedMode.profile === active &&
			cachedMode.root === root &&
			cachedMode.rules === rules &&
			cachedMode.paths === paths
		)
			return cachedMode.mode;
		const mode = capabilityMode({
			profile: active,
			root,
			repoRoot: paths.repoRoot,
			platform: process.platform,
			rules,
			scope: paths.scope,
			exists: paths.exists,
			repoExists: paths.repoExists,
			restorable: paths.restorable,
			isProtected: paths.isProtected,
		});
		cachedMode = { profile: active, root, rules, paths, mode };
		return mode;
	};
	const publishProfile = (next: CapabilitySetting): void => {
		if (!sessionActive) return;
		if (!profileEnvSaved) {
			previousProfileEnv = process.env[ENV_CAPABILITY_PROFILE];
			profileEnvSaved = true;
		}
		process.env[ENV_CAPABILITY_PROFILE] = next;
	};
	const restoreProfileEnv = (): void => {
		if (!profileEnvSaved) return;
		if (previousProfileEnv === undefined) delete process.env[ENV_CAPABILITY_PROFILE];
		else process.env[ENV_CAPABILITY_PROFILE] = previousProfileEnv;
		profileEnvSaved = false;
	};
	/**
	 * The profile a child session inherits through the process env. It is a derived mirror of the
	 * active session's setting, passed only so a child process starts on its parent's profile; the
	 * branch entry is this session's truth once it exists.
	 */
	const inheritedProfile = (): CapabilitySetting | undefined => {
		const raw = process.env[ENV_CAPABILITY_PROFILE]?.trim().toLowerCase();
		return raw === "workspace" || raw === "strict" || raw === "off" ? raw : undefined;
	};
	const refreshConfig = (root: string, projectTrusted = true) => {
		const loaded = loadCapabilityState(root, { projectTrusted });
		rules = loaded.rules;
		rejected = loaded.rejected;
		projectIgnored = loaded.projectIgnored === true;
		cachedMode = undefined;
		return loaded;
	};
	const ask = (): AskGate =>
		(askGate ??= createAskGate(pi, {
			entry: CAPABILITY_ASK_ENTRY,
			title: askTitle,
			repository: {
				label: trustLabel,
				allow: (verdict, ctx) => {
					const root = effectiveCwdOf(ctx);
					const grant = grantForVerdict(verdict, capabilityRepoRoot(root));
					if (grant === undefined) return false;
					addCapabilityGrant(grant);
					refreshConfig(root, projectTrustedOf(ctx));
					ctx.ui.notify(`capability: allowed for this repository (${grant.ruleId ?? "grant"})`, "info");
					return true;
				},
				deny: (verdict, ctx) => {
					const root = effectiveCwdOf(ctx);
					const denial = denialForVerdict(verdict, capabilityRepoRoot(root));
					if (denial === undefined) return false;
					addCapabilityDenial(denial);
					refreshConfig(root, projectTrustedOf(ctx));
					ctx.ui.notify(`capability: denied for this repository (${denial.ruleId ?? "denial"})`, "info");
					return true;
				},
			},
		}));
	const claimGate = (): void => {
		stopGate?.();
		stopGate = registerPolicyGate(pi, () => profile !== "off");
	};
	claimGate();

	const initialSaved = (next: CapabilitySetting): CapabilityProfile => (next === "off" ? "workspace" : next);
	const installProfile = (next: CapabilitySetting, saved: CapabilityProfile, record: boolean): void => {
		profile = next;
		savedProfile = saved;
		publishProfile(next);
		if (record) pi.appendEntry(CAPABILITY_PROFILE_ENTRY, { profile: next });
	};
	const changeProfile = (next: CapabilitySetting): void => {
		if (next === profile) return;
		const saved = next === "off" ? (profile === "off" ? savedProfile : profile) : next;
		installProfile(next, saved, true);
	};
	const restoreBranchProfile = (ctx: { sessionManager?: { getBranch?: () => unknown[] } } | undefined): void => {
		const entries = ctx?.sessionManager?.getBranch?.() ?? [];
		const found = branchProfileOf(entries);
		const fallback = baseProfile === "off" ? "workspace" : baseProfile;
		if (found === undefined) {
			installProfile(baseProfile, initialSaved(baseProfile), false);
			return;
		}
		const saved = found.profile === "off" ? (found.saved ?? fallback) : found.profile;
		installProfile(found.profile, saved, false);
	};
	const briefFor = async (ctx: { cwd: string }): Promise<CapabilityBrief> => ({
		profile,
		environment: await environment.lineFor(effectiveCwdOf(ctx)),
		sandbox: collectSandboxBackend(pi),
		rejected,
		projectIgnored,
	});

	pi.on("session_start", (_event, ctx) => {
		const cwd = (ctx as { cwd?: string } | undefined)?.cwd;
		const loaded = refreshConfig(
			cwd === undefined ? process.cwd() : effectiveCwdOf({ cwd }),
			projectTrustedOf(ctx as { isProjectTrusted?: () => boolean } | undefined),
		);
		baseProfile = inheritedProfile() ?? loaded.profile;
		sessionActive = true;
		environment.reset();
		cachedPaths = undefined;
		cachedMode = undefined;
		policyTable = buildPolicyTable(collectPolicyContributions(pi));
		askGate = undefined;
		pending = [];
		claimGate();
		restoreBranchProfile(ctx);
	});

	pi.on("session_tree", (_event, ctx) => {
		cachedMode = undefined;
		restoreBranchProfile(ctx);
	});

	pi.on("session_shutdown", () => {
		sessionActive = false;
		stopGate?.();
		stopGate = undefined;
		askGate?.clear();
		pending = [];
		restoreProfileEnv();
		environment.reset();
		cachedPaths = undefined;
		cachedMode = undefined;
	});

	pi.on("tool_call", async (event, ctx) => {
		const active = profile;
		if (active === "off") return undefined;
		const root = effectiveCwdOf(ctx);
		const paths = pathsFor(root);
		const profileMode = modeFor(active, root, paths);
		const tools = new Map<string, ToolInfo>();
		for (const tool of pi.getAllTools()) tools.set(tool.name, tool);
		const policy = stack([...collectPolicyModes(pi), profileMode], {
			tools: (name) => tools.get(name),
			table: policyTable,
		});
		const verdict = policy.verdict(event.toolName, event.input);
		if (verdict.tier === "allow") return undefined;
		if (verdict.tier === "deny") return { block: true, reason: `${verdict.prefix ?? ""}${verdict.why}` };
		const subject = subjectOf(event.toolName, event.input);
		const declined = await ask().allow(ctx, subject, verdict);
		if (declined === undefined) return undefined;
		if (!ctx.hasUI) {
			const recorded = recordPending(pending, subject, verdict);
			const hint = verdict.hint !== undefined ? `\n${verdict.hint}` : "";
			return {
				block: true,
				reason: `${verdict.prefix ?? ""}${declined}${hint}\nPending approval ${recorded.id}: the human can run \`/capability pending\` then \`/capability approve ${recorded.id}\`.`,
			};
		}
		return { block: true, reason: `${verdict.prefix ?? ""}${declined}` };
	});

	// The index is one message per session, so the model has the policy and environment before it
	// reaches for a shell.
	pi.on("before_agent_start", async (_event, ctx) => {
		if (profile === "off") return undefined;
		const brief = await briefFor(ctx);
		return {
			message: {
				customType: CAPABILITY_CONTEXT_TYPE,
				content: modelBrief(brief),
				display: false,
			},
		};
	});

	// `before_agent_start` injects one per session; a `/resume` replays the old ones, so keep the newest.
	pi.on("context", (event) => {
		const kept = retainNewest(event.messages, isCapabilityContext, { active: profile !== "off" });
		return kept ? { messages: kept } : undefined;
	});

	pi.registerCommand("capability", {
		description:
			"What this session can do: `/capability` prints the profile and index, `profile [workspace|strict|off]` changes it, `explain <command>` reads a command's effects, `grants` lists repository grants and denials plus session decisions with short ids, `revoke <short-id>` removes one, `pending` lists headless asks waiting for approval, `approve <id> [repo]` answers one, and `on`/`off` stay as compatibility verbs.",
		getArgumentCompletions: (prefix) => {
			const space = prefix.search(/\s/);
			if (space >= 0) {
				const verb = prefix.slice(0, space).toLowerCase();
				const arg = prefix
					.slice(space + 1)
					.trim()
					.toLowerCase();
				if (verb === "approve") {
					if (arg.includes(" ")) return null;
					const matches = pending.filter((entry) => entry.id.startsWith(arg));
					return matches.length > 0
						? matches.map((entry) => ({
								value: entry.id,
								label: `${entry.id}  ${entry.subject.replace(/\n/g, " ")}`,
							}))
						: null;
				}
				if (verb !== "revoke") return null;
				if (arg.includes(" ")) return null;
				const root = effectiveCwdOf({ cwd: process.cwd() });
				const state = loadCapabilityState(root);
				const records = decisionRecords(state, { allowed: [], denied: [] }).filter((record) => {
					const id = record.id?.toLowerCase();
					return record.shortId.toLowerCase().startsWith(arg) || (id !== undefined && id.startsWith(arg));
				});
				return records.length > 0
					? records.map((record) => ({
							value: record.shortId,
							label: `${record.shortId}  ${record.summary}`,
						}))
					: null;
			}
			const text = prefix.trim().toLowerCase();
			const options = VERBS.filter((verb) => verb.startsWith(text));
			return options.length > 0 ? options.map((value) => ({ value, label: value })) : null;
		},
		handler: async (args, ctx) => {
			const text = args.trim();
			const space = text.search(/\s/);
			const verb = (space < 0 ? text : text.slice(0, space)).toLowerCase();
			const rest = space < 0 ? "" : text.slice(space + 1).trim();
			if (verb === "off") {
				changeProfile("off");
			} else if (verb === "on") {
				if (profile === "off") changeProfile(savedProfile);
			} else if (verb === "snippets") {
				ctx.ui.notify(
					`capability: \`snippets\` is a legacy no-op — shell forms are no longer blocked; use \`/capability profile\` or an allow answer.`,
					"warning",
				);
			} else if (verb === "profile") {
				const next = rest.toLowerCase();
				if (next === "workspace" || next === "strict" || next === "off") {
					changeProfile(next);
				} else {
					ctx.ui.notify(`\`/capability profile\` takes workspace, strict or off — not "${rest}".`, "warning");
					return;
				}
			} else if (verb === "explain") {
				if (rest === "") {
					ctx.ui.notify("`/capability explain` needs a command.", "warning");
					return;
				}
				const active = profile === "off" ? "workspace" : profile;
				const root = effectiveCwdOf(ctx);
				const paths = pathsFor(root);
				const explanation = explainCommand(rest, {
					profile: active,
					root,
					repoRoot: paths.repoRoot,
					platform: process.platform,
					shell: preferredShell(process.platform),
					rules,
					scope: paths.scope,
					exists: paths.exists,
					repoExists: paths.repoExists,
					restorable: paths.restorable,
					isProtected: paths.isProtected,
				});
				ctx.ui.notify(`${rest}\n${formatExplanation(explanation)}`, "info");
				return;
			} else if (verb === "grants") {
				const root = effectiveCwdOf(ctx);
				const loaded = refreshConfig(root, projectTrustedOf(ctx));
				const branch = ctx.sessionManager?.getBranch?.() ?? [];
				const records = decisionRecords(loaded, {
					allowed: [...allowedKeys(branch, CAPABILITY_ASK_ENTRY)],
					denied: [...deniedKeys(branch, CAPABILITY_ASK_ENTRY)],
				});
				const lines = records.map(decisionLine);
				if (lines.length === 0) {
					ctx.ui.notify("capability: no repository grants, denials or session decisions.", "info");
				} else {
					ctx.ui.notify(lines.join("\n"), "info");
				}
				return;
			} else if (verb === "revoke") {
				if (rest === "") {
					ctx.ui.notify("`/capability revoke` needs a decision id.", "warning");
					return;
				}
				try {
					const root = effectiveCwdOf(ctx);
					const repo = capabilityRepoRoot(root);
					const loaded = refreshConfig(root, projectTrustedOf(ctx));
					const branch = ctx.sessionManager?.getBranch?.() ?? [];
					const allowed = allowedKeys(branch, CAPABILITY_ASK_ENTRY);
					const denied = deniedKeys(branch, CAPABILITY_ASK_ENTRY);
					const records = decisionRecords(loaded, {
						allowed: [...allowed],
						denied: [...denied],
					});
					const resolution = resolveDecision(records, rest);
					if (resolution.status === "none") {
						ctx.ui.notify(`capability: no grant, denial or session decision named "${rest}".`, "warning");
						return;
					}
					if (resolution.status === "ambiguous") {
						const ids = resolution.matches.map((record) => record.shortId).join(", ");
						ctx.ui.notify(
							`capability: "${rest}" matches more than one decision (${ids}) — use a longer id.`,
							"warning",
						);
						return;
					}
					const target = resolution.record;
					const stored = target.rule ?? target.id;
					let revoked = false;
					if (target.kind === "grant" && stored !== undefined) {
						revoked = removeCapabilityGrant(repo, stored);
					} else if (target.kind === "deny" && stored !== undefined) {
						revoked = removeCapabilityDenial(repo, stored);
					} else if (target.kind === "session" || target.kind === "denied") {
						if (target.id !== undefined && (allowed.has(target.id) || denied.has(target.id))) {
							pi.appendEntry(CAPABILITY_ASK_ENTRY, { key: target.id, revoked: true });
							revoked = true;
						}
					}
					if (!revoked) {
						ctx.ui.notify(`capability: no grant, denial or session decision named "${rest}".`, "warning");
						return;
					}
					if (target.kind === "grant" || target.kind === "deny") refreshConfig(root, projectTrustedOf(ctx));
					ctx.ui.notify(`capability: revoked ${target.shortId} (${target.summary}).`, "info");
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error);
					ctx.ui.notify(`capability: could not revoke ${rest}: ${message}`, "warning");
				}
				return;
			} else if (verb === "pending") {
				if (pending.length === 0) {
					ctx.ui.notify("capability: no pending approvals.", "info");
				} else {
					const lines = pending.map(
						(entry) => `pending   ${entry.id}  ${entry.subject.replace(/\n/g, " ")} — ${entry.why}`,
					);
					ctx.ui.notify(lines.join("\n"), "info");
				}
				return;
			} else if (verb === "approve") {
				const [query = "", ...flags] = rest.split(/\s+/).filter((part) => part !== "");
				if (query === "") {
					ctx.ui.notify("`/capability approve` needs a pending id.", "warning");
					return;
				}
				const lower = query.toLowerCase();
				const exact = pending.filter((entry) => entry.id.toLowerCase() === lower);
				const matches = exact.length > 0 ? exact : pending.filter((entry) => entry.id.startsWith(lower));
				if (matches.length !== 1) {
					ctx.ui.notify(
						matches.length === 0
							? `capability: no pending approval named "${query}".`
							: `capability: "${query}" matches more than one pending approval — use a longer id.`,
						"warning",
					);
					return;
				}
				const entry = matches[0] as PendingAsk;
				const wantRepo = flags.includes("repo");
				try {
					if (!wantRepo && entry.key !== undefined) {
						pi.appendEntry(CAPABILITY_ASK_ENTRY, { key: entry.key });
					} else {
						if (entry.selector === undefined) {
							ctx.ui.notify(
								`capability: pending ${entry.id} has no selector to store as a repository grant — approve it interactively instead.`,
								"warning",
							);
							return;
						}
						const root = effectiveCwdOf(ctx);
						const grant = grantForVerdict(
							{
								tier: "ask",
								why: entry.why,
								selector: entry.selector,
								...(entry.key === undefined ? {} : { key: entry.key }),
								...(entry.prefix === undefined ? {} : { prefix: entry.prefix }),
							},
							capabilityRepoRoot(root),
						);
						if (grant === undefined) {
							ctx.ui.notify(`capability: pending ${entry.id} cannot be stored as a repository grant.`, "warning");
							return;
						}
						addCapabilityGrant(grant);
						refreshConfig(root, projectTrustedOf(ctx));
					}
					pending = pending.filter((candidate) => candidate.id !== entry.id);
					ctx.ui.notify(`capability: approved ${entry.id} (${entry.subject.replace(/\n/g, " ")}).`, "info");
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error);
					ctx.ui.notify(`capability: could not approve ${entry.id}: ${message}`, "warning");
				}
				return;
			} else if (verb !== "" && verb !== "status") {
				ctx.ui.notify(
					`\`/capability\` takes on, off, status, profile, explain, grants, revoke, pending or approve — not "${verb}".`,
					"warning",
				);
				return;
			}
			ctx.ui.notify(statusBrief(await briefFor(ctx)), "info");
		},
	});
}

/** Record one headless ask so `/capability approve` can answer it; repeated calls share one entry. */
function recordPending(pending: PendingAsk[], subject: string, verdict: Verdict): PendingAsk {
	const id = createHash("sha256")
		.update(`${subject}|${verdict.key ?? ""}|${verdict.why}|${JSON.stringify(verdict.selector ?? null)}`)
		.digest("hex")
		.slice(0, 8);
	const existing = pending.find((entry) => entry.id === id);
	if (existing !== undefined) return existing;
	const entry: PendingAsk = {
		id,
		subject,
		why: verdict.why,
		...(verdict.key === undefined ? {} : { key: verdict.key }),
		...(verdict.selector === undefined ? {} : { selector: verdict.selector }),
		...(verdict.prefix === undefined ? {} : { prefix: verdict.prefix }),
	};
	pending.push(entry);
	return entry;
}

/** Whether project-local capability policy may load; an older host without the probe stays trusted. */
function projectTrustedOf(ctx: { isProjectTrusted?: () => boolean } | undefined): boolean {
	return typeof ctx?.isProjectTrusted === "function" ? ctx.isProjectTrusted() : true;
}

/** The repository-choice label: a trust wording for an unknown grant, the effect wording otherwise. */
function trustLabel(verdict: Verdict): string {
	const selector = verdict.selector;
	if (selector?.effect === "unknown" && typeof selector.program === "string") {
		const verb = typeof selector.verb === "string" ? ` ${selector.verb}` : "";
		return `Trust ${selector.program}${verb} in this repository`;
	}
	return ASK_REPO_CHOICE;
}

/** The dialog title: a headline naming the call, then the command or path on its own lines. */
function askTitle(call: string, verdict: Verdict): string {
	const [subject = "", ...detail] = call.split("\n");
	const headline = verdict.prefix?.includes("Plan mode") === true ? `Planning: ${subject}` : `Allow ${subject}?`;
	return detail.length === 0 ? headline : `${headline}\n${detail.join("\n")}`;
}

/** What a call is called in the ask dialog: the tool, its verb, and below it the command or path. */
function subjectOf(toolName: string, input: unknown): string {
	const fields = input as { action?: unknown; command?: unknown; path?: unknown; file_path?: unknown } | undefined;
	const action = typeof fields?.action === "string" ? fields.action : undefined;
	const base = action === undefined ? toolName : `${toolName} ${action}`;
	const detail = subjectDetail(toolName, fields);
	return detail === undefined ? base : `${base}\n${detail}`;
}

/** The command or path a call names, complete and safe to render. */
function subjectDetail(
	toolName: string,
	fields: { action?: unknown; command?: unknown; path?: unknown; file_path?: unknown } | undefined,
): string | undefined {
	if (fields === undefined) return undefined;
	if (toolName === BASH_TOOL || toolName === POWERSHELL_TOOL || (toolName === JOB_TOOL && fields.action === "start")) {
		return typeof fields.command === "string" ? commandDetail(fields.command) : undefined;
	}
	if (toolName === WRITE_TOOL || toolName === EDIT_TOOL) {
		const path = typeof fields.path === "string" ? fields.path : fields.file_path;
		if (typeof path !== "string") return undefined;
		const safe = sanitizeLine(path);
		return safe === "" ? undefined : safe;
	}
	return undefined;
}

/** The command as written: control characters neutralized, line structure kept, trailing space trimmed. */
function commandDetail(command: string): string | undefined {
	const lines = stripControlChars(command.replace(/\r\n?/g, "\n"))
		.split("\n")
		.map((line) => line.trimEnd());
	const detail = lines.join("\n").trim();
	return detail === "" ? undefined : detail;
}

/** Whether the message is the index this extension injects, by custom type rather than by its text. */
export function isCapabilityContext(message: unknown): boolean {
	return (
		typeof message === "object" &&
		message !== null &&
		(message as { customType?: unknown }).customType === CAPABILITY_CONTEXT_TYPE
	);
}
