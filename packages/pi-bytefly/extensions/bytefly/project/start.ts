/**
 * Project Start: the derived session-start notice, the hidden readiness context, and the `/start`
 * checklist. Everything is read-only except `/start verify [<command>]`, which records the project's
 * check command after a confirmation.
 */

import { join } from "node:path";
import { CONFIG_DIR_NAME, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { ProjectReadiness, ReadinessAction, ReadinessItem } from "@gavin-hu/pi-bytefly/lib/base/project.ts";
import { projectDocumentRoot, writeConfigValueAt } from "@gavin-hu/pi-bytefly/lib/host/config.ts";
import { ensureBaselineCommit, initializeRepository } from "@gavin-hu/pi-bytefly/lib/host/git/activate.ts";
import { createExecRunner } from "@gavin-hu/pi-bytefly/lib/host/git/runner.ts";
import { noticeMessage, retainNewest, type NoticeMessage } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { readProjectReadiness } from "@gavin-hu/pi-bytefly/lib/record/workflow/readiness.ts";
import { loadByteflyConfig } from "../footer/price/config.ts";

/** The custom type the hidden readiness context carries, so the context hook can prune stale copies. */
export const PROJECT_CONTEXT_TYPE = "bytefly-project-readiness";

/** Host seams for tests: the agent directory explicit settings are read from. */
export interface ProjectStartDeps {
	readonly agentDir?: string;
}

/** The one door an unmet row names. */
export function doorOf(action: ReadinessAction | undefined): string {
	switch (action) {
		case "git-init":
			return "run `/start git` or accept the first-write prompt";
		case "git-commit":
			return "make the first commit";
		case "init-instructions":
			return "`/skill:init` (writes it after plan approval)";
		case "set-check":
			return "`/start verify`";
		case "join-team":
			return "`/team join`";
		case "open-settings":
			return "`/bytefly`";
		default:
			return "";
	}
}

/** One checklist row's label, in the command's fixed order. */
const LABELS: Record<ReadinessItem["id"], string> = {
	git: "git",
	agents: "agents",
	verify: "verify",
	team: "team",
	look: "look",
	price: "price",
};

function rowLine(item: ReadinessItem): string {
	const mark = item.state === "ok" ? "✓" : item.state === "missing" ? "!" : "?";
	const door = item.state === "missing" || item.action !== undefined ? `  → ${doorOf(item.action)}` : "";
	return `${mark} ${LABELS[item.id].padEnd(8)} ${item.detail}${door}`;
}

/** The full `/start` checklist as plain text. */
export function checklistText(readiness: ProjectReadiness, cwd: string): string {
	return [
		`Project start — ${cwd}`,
		"────────────────────────────────────────────────────────────",
		...readiness.items.map(rowLine),
		"────────────────────────────────────────────────────────────",
		`${readiness.items.filter((item) => item.state === "ok").length} ready · ${readiness.blockers.length} to go · nothing written by /start`,
	].join("\n");
}

/** The model-facing, display:false context: facts and the doors, one line per row. */
export function readinessContextText(readiness: ProjectReadiness): string {
	const lines = readiness.items.map((item) => {
		const door = item.action === undefined ? "" : ` → ${doorOf(item.action)}`;
		return `${LABELS[item.id].padEnd(8)} ${item.state === "missing" ? "missing: " : ""}${item.detail}${door}`;
	});
	return `[project readiness]\n${lines.join("\n")}`;
}

/** The visible session-start notice: at most three blockers, naming `/start` for the rest. */
export function summaryNotice(readiness: ProjectReadiness): NoticeMessage {
	const shown = readiness.blockers.slice(0, 3);
	const items = shown.map((item) => ({ label: item.detail, detail: doorOf(item.action), severity: "warn" as const }));
	const content = [
		"bytefly · project start",
		...shown.map((item) => `! ${item.detail} → ${doorOf(item.action)}`),
		"full checklist: /start",
	].join("\n");
	return noticeMessage({
		content,
		details: { source: "bytefly", title: "Project start", severity: "info", items },
	});
}

function isProjectContext(message: unknown): boolean {
	return (
		typeof message === "object" &&
		message !== null &&
		(message as { customType?: unknown }).customType === PROJECT_CONTEXT_TYPE
	);
}

async function readinessOf(
	pi: Pick<ExtensionAPI, "exec" | "getActiveTools" | "getAllTools" | "getSettings">,
	ctx: Pick<ExtensionContext, "cwd" | "model">,
	deps: ProjectStartDeps,
): Promise<ProjectReadiness> {
	const settings = pi.getSettings?.() ?? {};
	const model = ctx.model === undefined ? undefined : `${ctx.model.provider}/${ctx.model.id}`;
	return readProjectReadiness(pi, {
		cwd: ctx.cwd,
		...(deps.agentDir === undefined ? {} : { agentDir: deps.agentDir }),
		activeTools: pi.getActiveTools(),
		registeredTools: pi.getAllTools().map((tool) => tool.name),
		settings,
		currency: loadByteflyConfig(ctx.cwd).currency.code,
		...(model === undefined ? {} : { model }),
	});
}

/** Register the session notice, hidden context and `/start` command. */
export function registerProjectStart(pi: ExtensionAPI, deps: ProjectStartDeps = {}): void {
	let contextSentFor: string | undefined;

	pi.on("session_start", async (_event, ctx) => {
		contextSentFor = undefined;
		const readiness = await readinessOf(pi, ctx, deps);
		if (ctx.mode !== "tui" || readiness.blockers.length === 0) return;
		pi.sendMessage(summaryNotice(readiness));
	});

	pi.on("session_tree", () => {
		contextSentFor = undefined;
	});

	pi.on("before_agent_start", async (_event, ctx) => {
		const key = ctx.sessionManager?.getSessionId?.() ?? ctx.cwd;
		if (contextSentFor === key) return undefined;
		contextSentFor = key;
		const readiness = await readinessOf(pi, ctx, deps);
		return {
			message: {
				customType: PROJECT_CONTEXT_TYPE,
				content: readinessContextText(readiness),
				display: false,
			},
		};
	});

	pi.on("context", (event) => {
		const kept = retainNewest(event.messages, isProjectContext);
		return kept === undefined ? undefined : { messages: kept };
	});

	pi.registerCommand("start", {
		description:
			"Show the read-only project checklist; `/start verify [<command>]` records the project's check command.",
		handler: async (args, ctx) => {
			const words = args.trim();
			if (words === "") {
				const readiness = await readinessOf(pi, ctx, deps);
				ctx.ui.notify(checklistText(readiness, ctx.cwd), "info");
				return;
			}
			if (words === "git") {
				const readiness = await readinessOf(pi, ctx, deps);
				const kind = readiness.facts.repo.kind;
				if (kind === "repo") {
					ctx.ui.notify("Already a git repository.", "info");
					return;
				}
				if (!ctx.hasUI) {
					ctx.ui.notify(
						kind === "none" ? "Run `git init -b main` and make a first commit." : "Make the first commit.",
						"info",
					);
					return;
				}
				const ok = await ctx.ui.confirm(
					kind === "none" ? "Initialize a git repository?" : "Create a baseline commit?",
					kind === "none"
						? "Initialize git on main, ignore .pi/ privately, and make a baseline commit?"
						: "This repository has no commits yet. Create an empty baseline commit?",
				);
				if (!ok) return;
				const run = createExecRunner(pi);
				const answer =
					kind === "none" ? await initializeRepository(run, ctx.cwd) : await ensureBaselineCommit(run, ctx.cwd);
				if (!answer.ok) ctx.ui.notify(`Could not initialize git: ${answer.error}`, "warning");
				else ctx.ui.notify("Git repository is ready on main", "info");
				return;
			}
			if (!words.startsWith("verify")) {
				ctx.ui.notify("`/start` takes no words, `git`, or `verify [<command>]`.", "warning");
				return;
			}
			const typed = words.slice("verify".length).trim();
			const readiness = await readinessOf(pi, ctx, deps);
			const command = typed === "" ? readiness.facts.check?.command : typed;
			if (command === undefined || command === "") {
				ctx.ui.notify("No check command found; add one to package.json or run `/start verify <command>`.", "warning");
				return;
			}
			if (!ctx.hasUI) {
				ctx.ui.notify(`Run /start verify ${command} in the TUI to write team.land.gate.`, "info");
				return;
			}
			const ok = await ctx.ui.confirm(
				"Record the project check command?",
				`Write team.land.gate = ${command} to .pi/bytefly.json`,
			);
			if (!ok) return;
			const target = join(projectDocumentRoot(ctx.cwd), CONFIG_DIR_NAME, "bytefly.json");
			try {
				writeConfigValueAt(target, "team", ["land", "gate"], command);
				ctx.ui.notify(`Recorded team.land.gate = ${command} in ${target}`, "info");
			} catch (error) {
				ctx.ui.notify(
					`Could not record the check command: ${error instanceof Error ? error.message : String(error)}`,
					"error",
				);
			}
		},
	});
}
