/**
 * The terminal plan fixture: one isolated temp workspace with the plan template, the real goal,
 * todo and plan extensions in a real Pi session, and the driver scripting model turns.
 */

import { openWorkspace } from "./workspace.ts";
import { withPi, type DriverTurn, type PiSession } from "./pi.ts";

export const PLAN_NOW = 1_760_000_000_000;

export interface PlanBodyOptions {
	title?: string;
	goal?: string;
	context?: string;
	step?: string;
	verification?: string;
}

/** A plan body that passes the write shape gate, with one editable sentence per section. */
export function planBody(options: PlanBodyOptions = {}): string {
	const title = options.title ?? "Test plan";
	const goal = options.goal ?? "The change lands.";
	const context = options.context ?? "Why now.";
	const step = options.step ?? "Do the first thing";
	const verification = options.verification ?? "The suites pass";
	return [
		`# ${title}`,
		"",
		"## Goal",
		goal,
		"",
		"## Context",
		context,
		"",
		"— files: ~ `src/app.ts`",
		"",
		"## Rules",
		"— none: no invariant moves",
		"",
		"## Contracts",
		"— none: nothing at the boundary moves",
		"",
		"## Risks",
		"- A risk — guard: a test proves it",
		"",
		"## Verification",
		`- [ ] ${verification} — run: \`bun --version\``,
		"",
		"## Steps",
		`1. ${step} — gate: judged`,
		"",
	].join("\n");
}

export interface PlanOptions {
	readonly turns: DriverTurn[];
	readonly caseName: string;
	readonly sessionId?: string;
}

export interface PlanFacts {
	readonly repo: string;
	readonly agentDir: string;
}

export async function withPlan<T>(
	options: PlanOptions,
	fn: (session: PiSession, facts: PlanFacts) => Promise<T>,
): Promise<T> {
	const workspace = openWorkspace({ template: "plan" });
	try {
		return await withPi(
			{
				cwd: workspace.repo,
				agentDir: workspace.agentDir,
				statePath: workspace.statePath,
				specPath: workspace.specPath,
				caseName: options.caseName,
				extensions: ["goal", "todo", "plan"],
				spec: { turns: options.turns },
			},
			async (session) => {
				return await fn(session, { repo: workspace.repo, agentDir: workspace.agentDir });
			},
		);
	} finally {
		workspace.close();
	}
}
