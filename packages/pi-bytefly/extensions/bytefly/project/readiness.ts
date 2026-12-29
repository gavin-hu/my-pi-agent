/**
 * Project readiness: the derived session-start notice and the hidden readiness context.
 * Everything here is read-only; the confirmed activation actions live in the project tool.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { ProjectReadiness, ReadinessAction } from "@gavin-hu/pi-bytefly/lib/base/project.ts";
import { hostSettings } from "@gavin-hu/pi-bytefly/lib/host/capabilities.ts";
import { noticeMessage, retainNewest, type NoticeMessage } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { PROJECT_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { ensureDeferredToolSearch } from "@gavin-hu/pi-bytefly/lib/host/tool-search.ts";
import { readProjectReadiness } from "./readiness-model.ts";
import { loadByteflyConfig } from "../footer/price/config.ts";
import { registerProjectTool } from "./tool.ts";

/** The custom type the hidden readiness context carries, so the context hook can prune stale copies. */
export const PROJECT_CONTEXT_TYPE = "bytefly-project-readiness";

/** Host seams for tests: the agent directory explicit settings are read from and the git probe. */
export interface ProjectReadinessDeps {
	readonly agentDir?: string;
	readonly gitAvailable?: () => boolean;
}

/** The door a person reads for an unmet row. */
export function doorOf(action: ReadinessAction | undefined): string {
	switch (action) {
		case "git-init":
			return "ask me to initialize git";
		case "git-commit":
			return "ask me to make the first commit";
		case "git-install":
			return "install git, then restart Pi";
		case "init-instructions":
			return "`/skill:init` (writes it after plan approval)";
		case "set-check":
			return "ask me to confirm the project check";
		case "provide-check":
			return "tell me the check command";
		default:
			return "";
	}
}

/** The door the agent reads for an unmet row. */
export function contextDoorOf(action: ReadinessAction | undefined): string {
	switch (action) {
		case "git-init":
		case "git-commit":
			return `load \`${PROJECT_TOOL}\` with \`tool_search\`, then \`project({ action: "git" })\``;
		case "git-install":
			return "ask the user to install git, then restart Pi";
		case "init-instructions":
			return "invoke the `init` skill";
		case "set-check":
			return `load \`${PROJECT_TOOL}\` with \`tool_search\`, then \`project({ action: "verify" })\``;
		case "provide-check":
			return `ask the user for the check command, then load \`${PROJECT_TOOL}\` with \`tool_search\` and call \`project({ action: "verify", command })\``;
		default:
			return "";
	}
}

/** Base row labels; a contributed row's own id is its label. */
const LABELS: Record<string, string> = {
	git: "git",
	agents: "agents",
	verify: "verify",
	look: "look",
	price: "price",
};

/** The model-facing, display:false context: unmet facts and the doors, one line per row. */
export function readinessContextText(readiness: ProjectReadiness): string {
	const lines = readiness.items
		.filter((item) => item.state !== "ok")
		.map((item) => {
			const door = item.action === undefined ? "" : ` → ${contextDoorOf(item.action)}`;
			const state = item.state === "missing" ? "missing: " : "unknown: ";
			return `${(LABELS[item.id] ?? item.id).padEnd(8)} ${state}${item.detail}${door}`;
		});
	return ["[project readiness]", ...(lines.length === 0 ? ["ready"] : lines)].join("\n");
}

/** The visible session-start notice: at most three blockers, naming doctor for the rest. */
export function summaryNotice(readiness: ProjectReadiness): NoticeMessage {
	const shown = readiness.blockers.slice(0, 3);
	const items = shown.map((item) => ({ label: item.detail, detail: doorOf(item.action), severity: "warn" as const }));
	const lines = shown.map((item) => {
		const door = doorOf(item.action);
		return door === "" ? `! ${item.detail}` : `! ${item.detail} → ${door}`;
	});
	const content = ["bytefly · project readiness", ...lines, "full check: /skill:doctor"].join("\n");
	return noticeMessage({
		content,
		details: { source: "bytefly", title: "Project readiness", severity: "info", items },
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
	pi: Pick<ExtensionAPI, "exec" | "events" | "getActiveTools" | "getAllTools" | "getSettings">,
	ctx: Pick<ExtensionContext, "cwd" | "model">,
	deps: ProjectReadinessDeps,
): Promise<ProjectReadiness> {
	const settings = hostSettings(pi);
	const model = ctx.model === undefined ? undefined : `${ctx.model.provider}/${ctx.model.id}`;
	return readProjectReadiness(pi, {
		cwd: ctx.cwd,
		...(deps.agentDir === undefined ? {} : { agentDir: deps.agentDir }),
		activeTools: pi.getActiveTools(),
		registeredTools: pi.getAllTools().map((tool) => tool.name),
		settings,
		currency: loadByteflyConfig(ctx.cwd).currency.code,
		...(model === undefined ? {} : { model }),
		...(deps.gitAvailable === undefined ? {} : { gitAvailable: deps.gitAvailable }),
	});
}

/** Register the session notice, hidden readiness context and the project activation tool. */
export function registerProjectReadiness(pi: ExtensionAPI, deps: ProjectReadinessDeps = {}): void {
	let lastContext: string | undefined;
	registerProjectTool(pi, deps.gitAvailable === undefined ? {} : { gitAvailable: deps.gitAvailable });

	pi.on("session_start", () => ensureDeferredToolSearch(pi));

	pi.on("session_start", async (_event, ctx) => {
		lastContext = undefined;
		const readiness = await readinessOf(pi, ctx, deps);
		if (ctx.mode !== "tui" || readiness.blockers.length === 0) return;
		pi.sendMessage(summaryNotice(readiness));
	});

	pi.on("session_tree", () => {
		lastContext = undefined;
	});

	pi.on("before_agent_start", async (_event, ctx) => {
		const readiness = await readinessOf(pi, ctx, deps);
		const content = readinessContextText(readiness);
		if (content === lastContext) return undefined;
		lastContext = content;
		return {
			message: {
				customType: PROJECT_CONTEXT_TYPE,
				content,
				display: false,
			},
		};
	});

	pi.on("context", (event) => {
		const kept = retainNewest(event.messages, isProjectContext);
		return kept === undefined ? undefined : { messages: kept };
	});
}
