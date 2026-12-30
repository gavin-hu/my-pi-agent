/**
 * The `project` tool: the two confirmed readiness activations the agent can perform after the
 * user's answer. `git` initializes a non-repository or creates an unborn repository's baseline;
 * `verify` records the project check command in `project.check`.
 *
 * Both confirm once through `ctx.ui.confirm` before writing. A decline, headless call, or failed
 * command writes nothing and says why; the readiness probe remains the only reader of the facts.
 */

import { join } from "node:path";
import { CONFIG_DIR_NAME, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { JsonValue } from "@earendil-works/pi-ai";
import { Type, type Static } from "typebox";
import { MAX_PROJECT_CHECK, PROJECT_CHECK_KEY, PROJECT_SECTION } from "@gavin-hu/pi-bytefly/lib/base/project.ts";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { projectDocumentRoot, writeConfigValueAt } from "@gavin-hu/pi-bytefly/lib/host/config.ts";
import { effectiveCwdOf } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { detectCheckCommand, probeRepo } from "@gavin-hu/pi-bytefly/lib/host/project.ts";
import {
	ensureBaselineCommit,
	excludePiDir,
	initializeRepository,
} from "@gavin-hu/pi-bytefly/lib/host/git/activate.ts";
import { createExecRunner } from "@gavin-hu/pi-bytefly/lib/host/git/runner.ts";
import { PROJECT_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { failedResult, textResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import {
	callLine,
	detailsOrLine,
	reuseLines,
	textRows,
	toolDetails,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";

const PROJECT_ACTIONS = ["git", "verify"] as const;
type ProjectAction = (typeof PROJECT_ACTIONS)[number];

export const ProjectParams = Type.Object({
	action: StringEnum(PROJECT_ACTIONS, {
		description: "`git` initializes a repository or baseline commit; `verify` records the project check command.",
	}),
	command: Type.Optional(
		Type.String({
			maxLength: MAX_PROJECT_CHECK,
			description: "`verify`: the check command; omit it to use the command detected from the project's manifest.",
		}),
	),
});

export const ProjectResult = Type.Object({
	action: StringEnum(PROJECT_ACTIONS),
	ok: Type.Boolean(),
	message: Type.String(),
	command: Type.Optional(Type.String()),
	path: Type.Optional(Type.String()),
	error: Type.Optional(Type.String()),
});

type ProjectArgs = Static<typeof ProjectParams>;

export interface ProjectToolDeps {
	readonly gitAvailable?: () => boolean;
}

export interface ProjectDetails {
	action: ProjectAction;
	ok: boolean;
	message: string;
	command?: string;
	path?: string;
	error?: string;
}

function structuredOf(details: ProjectDetails): Record<string, JsonValue> {
	const content: Record<string, JsonValue> = {
		action: details.action,
		ok: details.ok,
		message: details.message,
	};
	if (details.command !== undefined) content.command = details.command;
	if (details.path !== undefined) content.path = details.path;
	if (details.error !== undefined) content.error = details.error;
	return content;
}

function projectResult(details: ProjectDetails) {
	const structuredContent = structuredOf(details);
	const text = details.error === undefined ? details.message : `Error: ${details.error}`;
	return details.error === undefined
		? textResult(text, details, structuredContent)
		: failedResult(text, details, structuredContent);
}

async function gitActivation(
	pi: Pick<ExtensionAPI, "exec">,
	ctx: Pick<ExtensionContext, "cwd" | "hasUI" | "ui">,
	deps: ProjectToolDeps,
): Promise<ProjectDetails> {
	const workspace = effectiveCwdOf(ctx);
	const repo = await probeRepo(
		pi,
		workspace,
		deps.gitAvailable === undefined ? {} : { gitAvailable: deps.gitAvailable },
	);
	if (repo.kind === "repo") return { action: "git", ok: true, message: "Already a git repository." };
	if (repo.kind === "no-git") {
		return {
			action: "git",
			ok: false,
			message: "Git is not installed or not on PATH.",
			error: "Install git and make sure `git` is on PATH, then restart Pi.",
		};
	}
	const none = repo.kind === "none";
	if (!ctx.hasUI) {
		return {
			action: "git",
			ok: false,
			message: "Git activation needs a TUI confirmation.",
			error: none
				? "Run `git init -b main` and make a baseline commit in a shell."
				: "Make the first commit in a shell.",
		};
	}
	const confirmed = await ctx.ui
		.confirm(
			none ? "Initialize a git repository?" : "Create a baseline commit?",
			none
				? "Initialize git on main, ignore .pi/ privately, and make a baseline commit?"
				: "This repository has no commits yet. Create an empty baseline commit?",
		)
		.catch(() => false);
	if (!confirmed) return { action: "git", ok: false, message: "Cancelled; nothing was written." };
	const run = createExecRunner(pi);
	const answer = none ? await initializeRepository(run, workspace) : await ensureBaselineCommit(run, workspace);
	if (!answer.ok) {
		return { action: "git", ok: false, message: "Could not initialize git.", error: answer.error };
	}
	const { clearRepoMemo } = await import("@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts");
	clearRepoMemo(pi);
	return {
		action: "git",
		ok: true,
		message: none
			? "Initialized git on main with a baseline commit."
			: answer.committed
				? "Created the baseline commit."
				: "The repository already has a commit; .pi/ is ignored privately.",
	};
}

async function verifyActivation(
	pi: Pick<ExtensionAPI, "exec">,
	ctx: Pick<ExtensionContext, "cwd" | "hasUI" | "ui">,
	args: Partial<ProjectArgs>,
	deps: ProjectToolDeps,
): Promise<ProjectDetails> {
	const typed = typeof args.command === "string" ? args.command.trim() : "";
	const workspace = effectiveCwdOf(ctx);
	const target = join(projectDocumentRoot(workspace), CONFIG_DIR_NAME, "bytefly.json");
	const detected = typed === "" ? detectCheckCommand(workspace, { root: workspace })?.command : undefined;
	const command = typed !== "" ? typed : detected;
	if (command === undefined || command === "") {
		return {
			action: "verify",
			ok: false,
			message: "No check command found.",
			error: "Add a check script to the project or pass `command`.",
		};
	}
	if (command.length > MAX_PROJECT_CHECK || command.includes("\n")) {
		return {
			action: "verify",
			ok: false,
			message: "The check command must be one line of at most 200 characters.",
			error: `The command is not a single line of at most ${MAX_PROJECT_CHECK} characters.`,
		};
	}
	if (!ctx.hasUI) {
		return {
			action: "verify",
			ok: false,
			message: "Recording the project check needs a TUI confirmation.",
			error: `Set project.check = ${command} in ${target} yourself.`,
		};
	}
	const confirmed = await ctx.ui
		.confirm("Record the project check command?", `Write project.check = ${command} to ${target}`)
		.catch(() => false);
	if (!confirmed) return { action: "verify", ok: false, message: "Cancelled; nothing was written." };
	try {
		writeConfigValueAt(target, PROJECT_SECTION, [PROJECT_CHECK_KEY], command);
	} catch (error) {
		return {
			action: "verify",
			ok: false,
			message: "Could not record the project check.",
			command,
			path: target,
			error: error instanceof Error ? error.message : String(error),
		};
	}
	const repo = await probeRepo(
		pi,
		workspace,
		deps.gitAvailable === undefined ? {} : { gitAvailable: deps.gitAvailable },
	);
	if (repo.kind === "repo" || repo.kind === "unborn") {
		await excludePiDir(createExecRunner(pi), repo.root ?? workspace).catch(() => false);
	}
	return {
		action: "verify",
		ok: true,
		message: `Recorded project.check = ${command} in ${target}`,
		command,
		path: target,
	};
}

/** Register the model-facing project activation tool. */
export function registerProjectTool(pi: ExtensionAPI, deps: ProjectToolDeps = {}): void {
	pi.registerTool({
		name: PROJECT_TOOL,
		label: "Project",
		description:
			"Project readiness activation: `git` initializes a non-git directory on main (ignoring .pi/ privately) " +
			"or creates an unborn repository's baseline commit; `verify` detects a check command or takes `command` " +
			"and records it as project.check in the project's .pi/bytefly.json. A missing git on PATH is refused " +
			"with the install door; both actions confirm once in the TUI and write nothing when declined, headless, " +
			"or the command is absent.",
		promptSnippet: "Confirm a missing project readiness fact (git repository or check command).",
		promptGuidelines: [
			"When [project readiness] lists a missing git repository or baseline commit, call project with action git after the user confirms instead of asking the user to type a shell command.",
			"When [project readiness] says git is not installed or not on PATH, tell the user to install git and restart Pi; do not call project with action git, since it cannot initialize a repository.",
			"When the project needs a check command and project readiness shows none recorded, call project with action verify; pass command only when the project states a non-detected one.",
			"When [project readiness] says no check command was found, ask the user for the check command and pass `command` to project verify; never invent one.",
		],
		parameters: ProjectParams,
		outputSchema: ProjectResult,
		exposure: "deferred",
		annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
		executionMode: "sequential",

		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			const args = (params ?? {}) as Partial<ProjectArgs>;
			const action = args.action === "verify" ? "verify" : "git";
			if (args.action !== "git" && args.action !== "verify") {
				return projectResult({
					action,
					ok: false,
					message: "Unknown project action.",
					error: "action must be `git` or `verify`.",
				});
			}
			const details =
				action === "git" ? await gitActivation(pi, ctx, deps) : await verifyActivation(pi, ctx, args, deps);
			return projectResult(details);
		},

		renderCall(args, theme, context) {
			const action = typeof args.action === "string" ? args.action : "";
			return callLine(theme, context.lastComponent, PROJECT_TOOL, action, "end", context.argsComplete);
		},

		renderResult(result, options, theme, context) {
			const outcome = detailsOrLine(theme, result, options.expanded, toolDetails<ProjectDetails>(result.details));
			if ("line" in outcome) return reuseLines(context.lastComponent, textRows(outcome.line));
			const details = outcome.details;
			const line = sanitizeLine(details.error ?? details.message);
			return reuseLines(context.lastComponent, [
				{ text: paint(theme, result.isError ? "bad" : details.ok ? "ok" : "warn", line) },
			]);
		},
	});
}
