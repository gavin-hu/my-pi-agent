/**
 * The team pack's readiness contribution: the round's own row, computed from the tools base names
 * in its collect payload and the repository facts it already probed.
 *
 * A read also asks the gate setting, which migrates a legacy team `land.gate` into the neutral
 * `project.check` before base reads it.
 */

import type { ReadinessItem } from "@gavin-hu/pi-bytefly/lib/base/project.ts";
import type { ReadinessCollectFacts } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { readGateSetting } from "./card/gate.ts";
import { CARD_TOOL, TEAM_TOOL } from "./names.ts";

/** The tools whose presence is the round being installed in a session. */
const ROUND_TOOLS = [CARD_TOOL, TEAM_TOOL] as const;

/** The round's readiness row, or undefined while its tools are not registered. */
export function teamReadinessRow(facts: ReadinessCollectFacts): ReadinessItem | undefined {
	readGateSetting(facts.cwd, facts.agentDir === undefined ? {} : { agentDir: facts.agentDir });
	const registered = new Set(facts.registeredTools ?? []);
	if (!ROUND_TOOLS.some((tool) => registered.has(tool))) return undefined;
	const active = new Set(facts.activeTools ?? []);
	if (ROUND_TOOLS.some((tool) => active.has(tool))) {
		return { id: "team", state: "ok", detail: "card & team active" };
	}
	if (facts.repo.kind === "no-git") {
		return { id: "team", state: "unknown", detail: "needs git on PATH", action: "git-install" };
	}
	if (facts.repo.kind === "none") {
		return { id: "team", state: "unknown", detail: "needs a git repository", action: "git-init" };
	}
	if (facts.repo.kind === "unborn") {
		return { id: "team", state: "unknown", detail: "needs a first commit", action: "git-commit" };
	}
	return { id: "team", state: "missing", detail: "team tools are inactive (enable in /bytefly)" };
}
