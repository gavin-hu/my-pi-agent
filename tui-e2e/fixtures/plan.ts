/**
 * The terminal plan fixture: one isolated temp repository and agent directory, the real goal,
 * todo and plan extensions registered against the host, and one headless frame.
 *
 * Every case gets its own repository, agent store, session branch and frame, cleaned in `close()`;
 * the plan store reads `PI_CODING_AGENT_DIR`, which the workspace binds for the case's life.
 */

import { initTheme } from "@earendil-works/pi-coding-agent";
import goal from "@gavin-hu/pi-bytefly/extensions/goal/index.ts";
import planMode from "@gavin-hu/pi-bytefly/extensions/plan/index.ts";
import todo from "@gavin-hu/pi-bytefly/extensions/todo/index.ts";
import { createHost, type TuiHost } from "../harness/host.ts";
import { HeadlessScreen } from "../harness/screen.ts";
import { openTuiWorkspace, type TuiWorkspace } from "../harness/workspace.ts";
import { PlanScreen } from "../screens/plan.ts";

/** The fixed clock every host action and notice reads. */
export const PLAN_NOW = 1_760_000_000_000;

export interface PlanBodyOptions {
	title?: string;
	goal?: string;
	context?: string;
	step?: string;
	verification?: string;
}

/** A schema-3 plan body that passes the write shape gate, with one editable sentence per section. */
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

export interface TuiPlanFixture {
	readonly host: TuiHost;
	readonly screen: HeadlessScreen;
	readonly plan: PlanScreen;
	readonly workspace: TuiWorkspace;
	readonly repo: string;
	readonly agentDir: string;
	readonly now: () => number;
	tick: (ms?: number) => number;
	close: () => Promise<void>;
}

/** Build one isolated terminal plan session with the real extensions and their session start. */
export async function openTuiPlan(): Promise<TuiPlanFixture> {
	const workspace = await openTuiWorkspace({ files: { "src/app.ts": "export const one = 1;\n" } });
	// The review screen renders plan markdown through Pi's markdown theme, which needs its global
	// theme initialized before the headless frame paints a plan.
	initTheme();
	const screen = new HeadlessScreen();
	let clock = PLAN_NOW;
	const now = () => clock;
	let closed = false;
	try {
		const host = createHost({
			screen,
			cwd: workspace.repo,
			sessionId: "s-plan",
			sessionName: "plan-e2e",
			now,
			exec: workspace.exec,
		});
		goal(host.pi);
		todo(host.pi);
		planMode(host.pi, { startSweeps: "await" });
		await host.emit("session_start", { reason: "startup" });
		return {
			host,
			screen,
			plan: new PlanScreen(host),
			workspace,
			repo: workspace.repo,
			agentDir: workspace.agentDir,
			now,
			tick: (ms = 1000) => {
				clock += ms;
				return clock;
			},
			close: async () => {
				if (closed) return;
				closed = true;
				await host.emit("session_shutdown", {});
				screen.close();
				workspace.close();
			},
		};
	} catch (error) {
		screen.close();
		workspace.close();
		throw error;
	}
}
