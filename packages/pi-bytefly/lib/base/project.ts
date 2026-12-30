/**
 * Pure project-readiness model: derived facts and the one action each unmet fact needs.
 *
 * Nothing here reads a file, a git ref or a setting. A host probe fills the facts and this module
 * turns them into rows, so the session notice, hidden context and doctor cannot disagree about
 * what is missing or which door opens it.
 */

type ProjectRepoKind = "none" | "unborn" | "repo" | "no-git";

/** What kind of tree the session stands in, and the branches worth naming. */
export interface ProjectRepo {
	kind: ProjectRepoKind;
	/** Why git could not be read, when `no-git` came from a failed call rather than a missing binary. */
	reason?: string;
	root?: string;
	/** The branch HEAD names, absent outside a repository or on a detached HEAD. */
	branch?: string;
	/** The branch a landing or fresh worktree follows, absent when no ref names one. */
	defaultBranch?: string;
	inWorktree?: boolean;
}

/** The section of `bytefly.json` base owns for project facts. */
export const PROJECT_SECTION = "project";

/** The leaf in that section that records the project's check command. */
export const PROJECT_CHECK_KEY = "check";

/** How long one project check command may be: a line, not a script. */
export const MAX_PROJECT_CHECK = 200;

/** The check a file asks for; anything that is not one line is absent, not an error. */
export function normalizeProjectCheck(raw: unknown, base: string | undefined = undefined): string | undefined {
	if (raw === undefined) return base;
	if (typeof raw !== "string") return undefined;
	const text = raw.trim();
	if (text === "" || text.length > MAX_PROJECT_CHECK || text.includes("\n")) return undefined;
	return text;
}

/** The command a spot-check inherits when the project states one. */
export interface ProjectCheck {
	command: string;
	source: string;
	/** Whether the project setting records it; a manifest suggestion alone is not inherited. */
	recorded: boolean;
}

/** Appearance facts the probe can show without writing anything. */
interface ProjectLook {
	theme?: string;
	explicitTheme: boolean;
}

/** Price facts the footer uses, shown so a reader knows the default before a model no rate covers. */
interface ProjectPrice {
	currency: "CNY" | "USD";
	model?: string;
}

/** Everything the evaluator reads. All fields are values. */
export interface ProjectFacts {
	repo: ProjectRepo;
	instructions?: string;
	check?: ProjectCheck;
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

type ReadinessState = "ok" | "missing" | "unknown";

/** One row of the checklist: fact, evidence, and its single door. */
export interface ReadinessItem {
	id: string;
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

/** Turn the facts and any contributed rows into rows; a clean project produces rows but no blockers. */
export function evaluateReadiness(facts: ProjectFacts, contributed: readonly ReadinessItem[] = []): ProjectReadiness {
	const items: ReadinessItem[] = [];
	const git = facts.repo;
	if (git.kind === "no-git") {
		items.push({
			id: "git",
			state: "missing",
			detail: git.reason === undefined ? "git is not installed or not on PATH" : `git could not run: ${git.reason}`,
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

	items.push(...contributed);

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
