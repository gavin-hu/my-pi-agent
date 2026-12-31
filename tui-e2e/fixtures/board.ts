/**
 * The terminal e2e board fixture: one isolated temp git repository with a card branch carrying a
 * commit past `main`, the team config, a real Pi session with the team extension and the e2e
 * driver, and the seeded paired board.
 */

import { openWorkspace } from "./workspace.ts";
import { withPi, type DriverTurn, type ExtensionName, type PiSession } from "./pi.ts";

export const NOW = 1_760_000_000_000;

/** The card titles the paired suites share. */
export const CARDS = {
	flow: "Export orders as CSV",
	backlog: "Invoice totals round the wrong way",
	working: "Billing webhook accepts orders",
	done: "Shipped change 1",
} as const;

/** The card ids the paired seed returns. */
export interface BoardCards {
	flow: string;
	working: string;
	done: string;
}

/** The contract the flow card is written against. */
export const FLOW_CONTRACT = {
	goal: "An export downloads every order as CSV",
	acceptance: "A reader downloads one row per order",
	scopeOut: "No scheduled exports",
	verify: "bun --version",
} as const;

/** The plan name the flow card's contract records. */
export const FLOW_PLAN = "2026-10-26-1105-export-orders.md";

export const TEAM_CONFIG = {
	team: {
		names: ["billing-core"],
		wip: { perOwner: 20, plan: 3, execute: 5 },
		pen: { authority: "person" },
	},
} as const;

/** The name the fixture's session joins under; the board and `/team` belong to team mode. */
export const MEMBER_LABEL = "e2e-billing";

export interface BoardFixtureOptions {
	readonly turns?: DriverTurn[];
	readonly board?: Record<string, unknown>;
	readonly sessionId?: string;
	readonly extensions?: ExtensionName[];
	/** Leave the session solo; the default joins it under {@link MEMBER_LABEL} before the case runs. */
	readonly joined?: boolean;
	readonly caseName: string;
}

export interface BoardFacts {
	readonly repo: string;
	readonly agentDir: string;
	readonly storeDir: string;
	readonly planDir: string;
	readonly planPath: string;
	readonly cards: BoardCards;
}

export async function withBoard<T>(
	options: BoardFixtureOptions,
	fn: (session: PiSession, facts: BoardFacts) => Promise<T>,
): Promise<T> {
	const workspace = openWorkspace();
	workspace.writeConfig(TEAM_CONFIG);
	await workspace.initGit();
	const switched = await workspace.git(["switch", "-q", "-c", "work/board"]);
	if (switched.code !== 0) throw new Error(`git switch failed: ${switched.stderr.trim()}`);
	workspace.write("src/work.ts", "export const work = true;\n");
	const added = await workspace.git(["add", "--", "src/work.ts"]);
	if (added.code !== 0) throw new Error(`git add failed: ${added.stderr.trim()}`);
	const committed = await workspace.git(["commit", "-q", "-m", "start the card's work"]);
	if (committed.code !== 0) throw new Error(`git commit failed: ${committed.stderr.trim()}`);
	try {
		return await withPi(
			{
				cwd: workspace.repo,
				agentDir: workspace.agentDir,
				statePath: workspace.statePath,
				specPath: workspace.specPath,
				caseName: options.caseName,
				extensions: options.extensions ?? ["team"],
				spec: {
					fixture: { board: { preset: "paired", ...(options.board ?? {}) } },
					turns: options.turns ?? [],
				},
			},
			async (session) => {
				const vars = session.state.vars();
				if (typeof vars.seedError === "string") throw new Error(`board fixture seed failed: ${vars.seedError}`);
				const cards = vars.cards as Record<string, string>;
				const facts: BoardFacts = {
					repo: vars.repo as string,
					agentDir: vars.agentDir as string,
					storeDir: vars.storeDir as string,
					planDir: vars.planDir as string,
					planPath: vars.planPath as string,
					cards: {
						flow: cards.flow ?? "",
						working: cards.working ?? "",
						done: cards.done ?? "",
					},
				};
				if (options.joined !== false) {
					await session.command(`/team join ${MEMBER_LABEL}`);
					await session.waitText(`team: on the team as ${MEMBER_LABEL}`);
				}
				return await fn(session, facts);
			},
		);
	} finally {
		workspace.close();
	}
}
