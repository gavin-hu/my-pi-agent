/**
 * The session's project readiness: host probes, the team's configured check gate, and the active
 * tools, evaluated through the pure model. One read-only call feeds the session notice, hidden
 * context, doctor and the project tool, so no surface invents a second answer.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { evaluateReadiness, type ProjectCheck, type ProjectReadiness, type ProjectTools } from "../../base/project.ts";
import { explicitPiSettings } from "../../host/pi-settings.ts";
import { detectCheckCommand, instructionFileAt, probeRepo } from "../../host/project.ts";
import { readTeamConfig } from "../board/settings.ts";
import { CARD_TOOL, TEAM_TOOL } from "../../host/tool-names.ts";

/** The session facts the caller already holds; nothing here is read from a global. */
export interface ReadinessEnv {
	cwd: string;
	agentDir?: string;
	activeTools?: readonly string[];
	registeredTools?: readonly string[];
	settings?: { theme?: unknown };
	currency?: "CNY" | "USD";
	model?: string;
	gitAvailable?: () => boolean;
}

/**
 * Read what the project currently has. No write, and outside a repository no git process runs
 * (the repository probe gates on the filesystem marker first).
 */
export async function readProjectReadiness(
	pi: Pick<ExtensionAPI, "exec">,
	env: ReadinessEnv,
): Promise<ProjectReadiness> {
	const repoOptions = env.gitAvailable === undefined ? {} : { gitAvailable: env.gitAvailable };
	const [repo, instructions, detected] = await Promise.all([
		probeRepo(pi, env.cwd, repoOptions),
		Promise.resolve(instructionFileAt(env.cwd)),
		Promise.resolve(detectCheckCommand(env.cwd)),
	]);
	const teamConfig = readTeamConfig(env.cwd, env.agentDir === undefined ? {} : { agentDir: env.agentDir });
	const check: ProjectCheck | undefined =
		teamConfig.land.gate === undefined
			? detected
			: { command: teamConfig.land.gate, source: "team.land.gate", recorded: true };
	const explicit = explicitPiSettings(env.cwd, env.agentDir === undefined ? {} : { agentDir: env.agentDir });
	const registered = new Set(env.registeredTools ?? []);
	const active = new Set(env.activeTools ?? []);
	const installed = registered.has(CARD_TOOL) || registered.has(TEAM_TOOL);
	const team: ProjectTools | undefined = installed
		? { installed, active: active.has(CARD_TOOL) || active.has(TEAM_TOOL) }
		: undefined;
	const theme = typeof env.settings?.theme === "string" && env.settings.theme !== "" ? env.settings.theme : undefined;
	return evaluateReadiness({
		repo,
		...(instructions === undefined ? {} : { instructions }),
		...(check === undefined ? {} : { check }),
		...(team === undefined ? {} : { team }),
		look: {
			...(theme === undefined ? {} : { theme }),
			explicitTheme: explicit.theme,
		},
		price: {
			currency: env.currency ?? "USD",
			...(env.model === undefined ? {} : { model: env.model }),
		},
	});
}
