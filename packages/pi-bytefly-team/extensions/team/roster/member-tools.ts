/**
 * The round's tool list: `card` is active in every git repository, `team` joins it once the session
 * is on the team, and neither is offered outside a repository. Plan mode stays authoritative; a
 * leave waits for the next boundary so an in-flight response cannot lose a tool mid-turn.
 *
 * A leaf on purpose: `member/register.ts` reconciles the list at registration, so it must reach this
 * module statically without pulling `roster/join.ts` — and with it the store and the roster — into
 * the entry's registration graph. Only the mode's own read is needed here, and it is neutral floor.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isPlanModeEnabled } from "@gavin-hu/pi-bytefly/lib/host/mode-state.ts";
import { CARD_TOOL, TEAM_TOOL } from "../tool/names.ts";

/** One tool whose availability the repository — and, for some, membership — decides. */
export interface MemberToolSpec {
	readonly name: string;
	/** Offered only while the session is on the team; absent means the repository decides alone. */
	readonly needsJoin?: boolean;
}

/** The round's two tools: `card` for every git repository, `team` once the session joins. */
export const MEMBER_TOOL_SPECS: readonly MemberToolSpec[] = [{ name: CARD_TOOL }, { name: TEAM_TOOL, needsJoin: true }];

/** What the model's tool list is offered: a boundary reconcile, and an additions-only join hook. */
export interface MemberTools {
	/**
	 * Reconcile the active list with the repository at a run boundary (`session_start`,
	 * `session_tree`, `before_agent_start`): add the round's tools inside a git repository, withdraw
	 * them outside one, and never add while plan mode is engaged. The live set is the input, so a
	 * writer that removed a name is repaired, and a write happens only when the list actually moves.
	 */
	sync(ctx: ExtensionContext): Promise<void>;
	/**
	 * Add the round's tools after a join or take lands, additions-only and never while planning.
	 * A leave or lapse waits for the next boundary `sync` so an in-flight response cannot lose a tool.
	 */
	activate(ctx: ExtensionContext): Promise<void>;
}

/** What the tool list needs beyond the host and the session: the repository and membership facts. */
export interface MemberToolsOptions {
	/** Whether the working directory is inside a git repository: the round is offered there and nowhere else. */
	hasGit: (ctx: ExtensionContext) => Promise<boolean>;
	/** Whether this session is on the team, for the tools whose spec asks for it; absent is not joined. */
	joined?: (ctx: ExtensionContext) => Promise<boolean>;
	/** The tools the repository decides; the round's own two unless a suite names another set. */
	specs?: readonly MemberToolSpec[];
}

/**
 * The one place the repository decides the round's tool list.
 *
 * No cached `offered` flag: every call asks whether the directory is a git repository, reads
 * `getAllTools()` and the live `getActiveTools()`, derives the desired set and writes once only when
 * that set differs. The surviving order is kept; missing names are appended in the specs' order.
 * Plan mode stays authoritative — it is asked from the branch on every call, and nothing is
 * activated while it is on. Outside a git repository the round is closed, so neither tool is
 * offered, solo board included.
 */
export function createMemberTools(
	pi: Pick<ExtensionAPI, "getActiveTools" | "setActiveTools" | "getAllTools">,
	options: MemberToolsOptions,
): MemberTools {
	const specs = options.specs ?? MEMBER_TOOL_SPECS;
	const registered = (): Set<string> => new Set(pi.getAllTools().map((tool) => tool.name));
	const write = (next: readonly string[]): void => {
		const active = pi.getActiveTools();
		if (next.length === active.length && next.every((name, index) => name === active[index])) return;
		pi.setActiveTools([...next]);
	};
	const joinWanted = async (ctx: ExtensionContext): Promise<boolean> =>
		options.joined === undefined ? false : await options.joined(ctx).catch(() => false);
	return {
		async sync(ctx) {
			const git = await options.hasGit(ctx).catch(() => false);
			const joined = git ? await joinWanted(ctx) : false;
			const names = registered();
			const planning = isPlanModeEnabled(ctx.sessionManager.getBranch());
			const wanted = (spec: MemberToolSpec): boolean =>
				git && names.has(spec.name) && (spec.needsJoin !== true || joined);
			const active = pi.getActiveTools();
			const drop = new Set(specs.filter((spec) => names.has(spec.name) && !wanted(spec)).map((spec) => spec.name));
			const next = active.filter((name) => !drop.has(name));
			if (!planning) {
				for (const spec of specs) {
					if (!wanted(spec) || next.includes(spec.name)) continue;
					next.push(spec.name);
				}
			}
			write(next);
		},
		async activate(ctx) {
			if (isPlanModeEnabled(ctx.sessionManager.getBranch())) return;
			if (!(await options.hasGit(ctx).catch(() => false))) return;
			const joined = await joinWanted(ctx);
			const names = registered();
			const active = pi.getActiveTools();
			const next = [...active];
			for (const spec of specs) {
				if (!names.has(spec.name) || next.includes(spec.name)) continue;
				if (spec.needsJoin === true && !joined) continue;
				next.push(spec.name);
			}
			write(next);
		},
	};
}
