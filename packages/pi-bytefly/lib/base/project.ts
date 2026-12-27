/**
 * Pure project-readiness model: derived facts and the one action each unmet fact needs.
 *
 * Nothing here reads a file, a git ref or a setting. A host probe fills the facts and this module
 * turns them into rows, so the session notice, `/start` and an inline gate cannot disagree about
 * what is missing or which door opens it.
 */

export type ProjectRepoKind = "none" | "unborn" | "repo";

/** What kind of tree the session stands in, and the branches worth naming. */
export interface ProjectRepo {
	kind: ProjectRepoKind;
	root?: string;
	/** The branch HEAD names, absent outside a repository or on a detached HEAD. */
	branch?: string;
	/** The branch a landing or fresh worktree follows, absent when no ref names one. */
	defaultBranch?: string;
	inWorktree?: boolean;
}

/** The command a card's spot-check inherits when the project states one. */
export interface ProjectCheck {
	command: string;
	source: string;
}

/** Whether the round is installed and whether its tools are live in this session. */
export interface ProjectTools {
	installed: boolean;
	active: boolean;
}

/** Appearance facts the probe can show without writing anything. */
export interface ProjectLook {
	theme?: string;
	explicitTheme: boolean;
	explicitStartup: boolean;
}

/** Price facts the footer uses, shown so a reader knows the default before an unpriced turn. */
export interface ProjectPrice {
	currency: "CNY" | "USD";
	model?: string;
}

/** Everything the evaluator reads. All fields are values. */
export interface ProjectFacts {
	repo: ProjectRepo;
	instructions?: string;
	check?: ProjectCheck;
	team?: ProjectTools;
	look: ProjectLook;
	price: ProjectPrice;
}

/** The one action an unmet row offers. */
export type ReadinessAction =
	| "git-init"
	| "git-commit"
	| "init-instructions"
	| "set-check"
	| "join-team"
	| "open-settings";

export type ReadinessState = "ok" | "missing" | "unknown";

/** One row of the checklist: fact, evidence, what it unlocks, and its single door. */
export interface ReadinessItem {
	id: "git" | "agents" | "verify" | "team" | "look" | "price";
	state: ReadinessState;
	detail: string;
	unlocks: string;
	action?: ReadinessAction;
}

/** The derived checklist and its blockers. */
export interface ProjectReadiness {
	facts: ProjectFacts;
	items: ReadinessItem[];
	blockers: ReadinessItem[];
}

/** Turn the facts into rows; a clean project produces rows but no blockers. */
export function evaluateReadiness(facts: ProjectFacts): ProjectReadiness {
	const items: ReadinessItem[] = [];
	const git = facts.repo;
	if (git.kind === "none") {
		items.push({
			id: "git",
			state: "missing",
			detail: "not a git repository yet",
			unlocks: "worktree, rewind, git history, team board",
			action: "git-init",
		});
	} else if (git.kind === "unborn") {
		items.push({
			id: "git",
			state: "missing",
			detail: `unborn repository${git.branch === undefined ? "" : ` on ${git.branch}`} · no commit yet`,
			unlocks: "worktree and landing",
			action: "git-commit",
		});
	} else {
		const branch = git.branch === undefined ? "detached" : git.branch;
		const trunk =
			git.defaultBranch !== undefined && git.defaultBranch !== git.branch ? ` · default ${git.defaultBranch}` : "";
		const tree = git.inWorktree ? " · worktree" : "";
		items.push({
			id: "git",
			state: "ok",
			detail: `repository · ${branch}${trunk}${tree}`,
			unlocks: "",
		});
	}

	items.push(
		facts.instructions === undefined
			? {
					id: "agents",
					state: "missing",
					detail: "no AGENTS.md here",
					unlocks: "project conventions and commands",
					action: "init-instructions",
				}
			: { id: "agents", state: "ok", detail: facts.instructions, unlocks: "" },
	);

	items.push(
		facts.check === undefined
			? {
					id: "verify",
					state: "missing",
					detail: "no check command found",
					unlocks: "card spot-check and landing evidence",
					action: "set-check",
				}
			: { id: "verify", state: "ok", detail: `${facts.check.command} · ${facts.check.source}`, unlocks: "" },
	);

	if (facts.team?.installed === true) {
		if (facts.team.active) {
			items.push({ id: "team", state: "ok", detail: "card & team active", unlocks: "" });
		} else if (git.kind === "none") {
			items.push({
				id: "team",
				state: "missing",
				detail: "needs a git repository",
				unlocks: "solo board and team round",
				action: "git-init",
			});
		} else if (git.kind === "unborn") {
			items.push({
				id: "team",
				state: "missing",
				detail: "needs a first commit",
				unlocks: "solo board and team round",
				action: "git-commit",
			});
		} else {
			items.push({
				id: "team",
				state: "missing",
				detail: "team tools are inactive",
				unlocks: "solo board and team round",
				action: "open-settings",
			});
		}
	}

	const theme = facts.look.theme === undefined ? "bytefly default" : `theme: ${facts.look.theme}`;
	const lookState =
		theme === "bytefly default"
			? "bytefly default (explicit settings win)"
			: `${theme}${facts.look.explicitTheme ? "" : " (default)"}`;
	items.push({ id: "look", state: "ok", detail: lookState, unlocks: "", action: "open-settings" });

	const price = facts.price.currency === "USD" ? "USD · Pi recorded cost" : "CNY · published rates";
	items.push({
		id: "price",
		state: "ok",
		detail: facts.price.model === undefined ? price : `${price} · ${facts.price.model}`,
		unlocks: "",
		action: "open-settings",
	});

	return { facts, items, blockers: items.filter((item) => item.state === "missing") };
}
