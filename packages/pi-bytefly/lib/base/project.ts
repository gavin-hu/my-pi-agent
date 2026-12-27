/**
 * Pure project-readiness model: derived facts and the one action each unmet fact needs.
 *
 * Nothing here reads a file, a git ref or a setting. A host probe fills the facts and this module
 * turns them into rows, so the session notice, hidden context and doctor cannot disagree about
 * what is missing or which door opens it.
 */

export type ProjectRepoKind = "none" | "unborn" | "repo" | "no-git";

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
	/** Whether `team.land.gate` records it; a manifest suggestion alone is not inherited by cards. */
	recorded: boolean;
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
	| "git-install"
	| "init-instructions"
	| "set-check"
	| "provide-check";

export type ReadinessState = "ok" | "missing" | "unknown";

/** One row of the checklist: fact, evidence, and its single door. */
export interface ReadinessItem {
	id: "git" | "agents" | "verify" | "team" | "look" | "price";
	state: ReadinessState;
	detail: string;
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
	if (git.kind === "no-git") {
		items.push({
			id: "git",
			state: "missing",
			detail: "git is not installed or not on PATH",
			action: "git-install",
		});
	} else if (git.kind === "none") {
		items.push({
			id: "git",
			state: "missing",
			detail: "not a git repository yet",
			action: "git-init",
		});
	} else if (git.kind === "unborn") {
		items.push({
			id: "git",
			state: "missing",
			detail: `unborn repository${git.branch === undefined ? "" : ` on ${git.branch}`} · no commit yet`,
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
		});
	}

	items.push(
		facts.instructions === undefined
			? {
					id: "agents",
					state: "missing",
					detail: "no AGENTS.md here",
					action: "init-instructions",
				}
			: { id: "agents", state: "ok", detail: facts.instructions },
	);

	items.push(
		facts.check === undefined
			? {
					id: "verify",
					state: "unknown",
					detail: "no check command found",
					action: "provide-check",
				}
			: facts.check.recorded
				? { id: "verify", state: "ok", detail: `${facts.check.command} · ${facts.check.source}` }
				: {
						id: "verify",
						state: "unknown",
						detail: `${facts.check.command} · ${facts.check.source} (detected, not recorded)`,
						action: "set-check",
					},
	);

	if (facts.team?.installed === true) {
		if (facts.team.active) {
			items.push({ id: "team", state: "ok", detail: "card & team active" });
		} else if (git.kind === "no-git") {
			items.push({
				id: "team",
				state: "unknown",
				detail: "needs git on PATH",
				action: "git-install",
			});
		} else if (git.kind === "none") {
			items.push({
				id: "team",
				state: "unknown",
				detail: "needs a git repository",
				action: "git-init",
			});
		} else if (git.kind === "unborn") {
			items.push({
				id: "team",
				state: "unknown",
				detail: "needs a first commit",
				action: "git-commit",
			});
		} else {
			items.push({
				id: "team",
				state: "missing",
				detail: "team tools are inactive (enable in /bytefly)",
			});
		}
	}

	const theme = facts.look.theme === undefined ? "bytefly default" : `theme: ${facts.look.theme}`;
	const lookState =
		theme === "bytefly default"
			? "bytefly default (explicit settings win)"
			: `${theme}${facts.look.explicitTheme ? "" : " (default)"}`;
	items.push({ id: "look", state: "ok", detail: lookState });

	const price = facts.price.currency === "USD" ? "USD · Pi recorded cost" : "CNY · published rates";
	items.push({
		id: "price",
		state: "ok",
		detail: facts.price.model === undefined ? price : `${price} · ${facts.price.model}`,
	});

	return { facts, items, blockers: items.filter((item) => item.state === "missing") };
}
