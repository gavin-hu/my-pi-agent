/**
 * The session's project readiness: host probes, the project's recorded check setting, contributed
 * rows, and the active tools, evaluated through the pure model. One read-only call feeds the
 * session notice, hidden context, doctor and the project tool, so no surface invents a second
 * answer.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { evaluateReadiness, type ProjectCheck, type ProjectReadiness } from "@gavin-hu/pi-bytefly/lib/base/project.ts";
import {
	detectCheckCommand,
	instructionFileAt,
	loadProjectConfig,
	probeRepo,
} from "@gavin-hu/pi-bytefly/lib/host/project.ts";
import { collectReadinessContributions } from "@gavin-hu/pi-bytefly/lib/host/readiness.ts";
import { explicitPiSettings } from "../settings/pi-settings.ts";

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
 * Read what the project currently has. No write of the base's own, and outside a repository no
 * git process runs (the repository probe gates on the filesystem marker first).
 */
export async function readProjectReadiness(
	pi: Pick<ExtensionAPI, "exec"> & Partial<Pick<ExtensionAPI, "events">>,
	env: ReadinessEnv,
): Promise<ProjectReadiness> {
	const repoOptions = env.gitAvailable === undefined ? {} : { gitAvailable: env.gitAvailable };
	const [repo, instructions, detected] = await Promise.all([
		probeRepo(pi, env.cwd, repoOptions),
		Promise.resolve(instructionFileAt(env.cwd)),
		Promise.resolve(detectCheckCommand(env.cwd)),
	]);
	const contributed = collectReadinessContributions(pi, {
		cwd: env.cwd,
		...(env.agentDir === undefined ? {} : { agentDir: env.agentDir }),
		repo,
		...(env.activeTools === undefined ? {} : { activeTools: env.activeTools }),
		...(env.registeredTools === undefined ? {} : { registeredTools: env.registeredTools }),
	});
	const project = loadProjectConfig(env.cwd, env.agentDir === undefined ? {} : { agentDir: env.agentDir });
	const check: ProjectCheck | undefined =
		project.check === undefined ? detected : { command: project.check, source: "project.check", recorded: true };
	const explicit = explicitPiSettings(env.cwd, env.agentDir === undefined ? {} : { agentDir: env.agentDir });
	const theme = typeof env.settings?.theme === "string" && env.settings.theme !== "" ? env.settings.theme : undefined;
	return evaluateReadiness(
		{
			repo,
			...(instructions === undefined ? {} : { instructions }),
			...(check === undefined ? {} : { check }),
			look: {
				...(theme === undefined ? {} : { theme }),
				explicitTheme: explicit.theme,
			},
			price: {
				currency: env.currency ?? "USD",
				...(env.model === undefined ? {} : { model: env.model }),
			},
		},
		contributed,
	);
}
