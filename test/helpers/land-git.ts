/**
 * The landing verb's seam, as the suites drive it: a scripted `RunGit`, the shas a case reads, the
 * verb a call runs, and the one call each case makes.
 *
 * Shared because the verb's own suite, the append-hotspot suite and the door's suite all need the
 * same script — a second copy of `fakeGit` would be the drift the landing gate exists to refuse, and
 * the hotspot cases outgrew the suite they started in (#905). Nothing here touches a repository:
 * every case is a script of git's answers, so the order the commands run in is what is pinned.
 *
 * A landing writes no file, and the one ref it moves is the remote's: the script runs from the fetch
 * through the private arena to the push, so a case pins the order the commands run in rather than a
 * repository's state.
 */

import { boardCard } from "./fixtures/board-cards.ts";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { landCard } from "@gavin-hu/pi-bytefly-team/extensions/team/card/land.ts";
import { landScopeProblem, landSubject } from "@gavin-hu/pi-bytefly-team/extensions/team/card/land-subject.ts";
import { declaredSuites, suiteFileOf } from "@gavin-hu/pi-bytefly-team/extensions/team/card/suite-declarations.ts";
import type { LandingVerb } from "@gavin-hu/pi-bytefly-team/extensions/team/card/verb.ts";
import type { RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/runner.ts";

export const BASE = "1111111111111111111111111111111111111111";
export const BRANCH = "2222222222222222222222222222222222222222";
export const REVIEWED = "3333333333333333333333333333333333333333";
export const MERGE = "4444444444444444444444444444444444444444";
/** The tree `REVIEWED` carries, which a sign's own `tree` is compared with (#1320). */
export const TREE = "5555555555555555555555555555555555555555";

/**
 * The name one attempt's arena carries, and the path it addresses.
 *
 * An arena is named by the attempt, not by the repository: a case hands the token in so the argv it
 * pins is the argv a reader can check, and the two-attempt case in `domain/land.test.ts` hands two.
 */
export const TOKEN = "attempt-one";
export const ARENA = `/repo/.pi/landing/${TOKEN}`;

/** The push a landing makes: the lease names the base the arena was cut from, which is the value
 * `<remote>/<branch>` must still hold — the compare-and-swap the verb used to infer. */
export const PUSH = ["push", `--force-with-lease=main:${BASE}`, "origin", "HEAD:main"];

/** One scripted answer; an array is consumed in call order for a command asked twice. */
export interface Answer {
	code?: number;
	stdout?: string;
	stderr?: string;
}

/** A git seam that answers from a script, recording every argv it was handed. */
export function fakeGit(script: Record<string, Answer | Answer[]>) {
	const calls: string[][] = [];
	const queues = new Map<string, Answer[]>();
	for (const [key, value] of Object.entries(script)) queues.set(key, Array.isArray(value) ? [...value] : [value]);
	const run: RunGit = async (args) => {
		calls.push(args);
		const key = args.slice(0, 2).join(" ");
		const queue = queues.get(key) ?? queues.get(args[0] ?? "");
		const answer = queue?.length === 1 ? queue[0] : queue?.shift();
		if (answer === undefined) return { stdout: "", stderr: `no answer for "${key}"`, code: 128 };
		return { stdout: answer.stdout ?? "", stderr: answer.stderr ?? "", code: answer.code ?? 0 };
	};
	return { run, calls, argv: (verb: string) => calls.filter((args) => args[0] === verb) };
}

/** The script a clean landing hears: everything succeeds, and `main` is on the remote's tip. */
export function cleanLanding(overrides: Record<string, Answer | Answer[]> = {}) {
	return {
		fetch: { stdout: "" },
		// The arena asks for the common git directory, clears a stale tree, and cuts a detached worktree
		// at the fetched trunk. `HEAD` is read twice: the base on open, and the merge after it.
		"rev-parse --path-format=absolute": { stdout: "/repo/.git\n" },
		"worktree prune": { stdout: "" },
		"worktree remove": { stdout: "" },
		"worktree add": { stdout: "" },
		"rev-parse HEAD": [{ stdout: `${BASE}\n` }, { stdout: `${MERGE}\n` }],
		"rev-parse worktree-one": { stdout: `${REVIEWED}\n` },
		// Where `origin/main` and the signed branch part: the trunk's own tip, so the merge these two make
		// adds nothing but the tree the gate read (#1658). A case that moves the base answers an older one.
		[`merge-base ${BASE}`]: { stdout: `${BASE}\n` },
		// The tree the reviewed commit carries, which a sign that recorded one is compared with (#1320).
		[`rev-parse ${REVIEWED}^{tree}`]: { stdout: `${TREE}\n` },
		merge: { stdout: "" },
		"merge-base --is-ancestor": { stdout: "" },
		"diff --numstat": { stdout: "59\t0\textensions/team/lead-gate.test.ts\n" },
		push: { stdout: "" },
		// After the push: the branch the merge landed, deleted. A case that needs git to refuse it
		// scripts its own answer, because the refusal is the reason the clause exists.
		branch: { stdout: "" },
		...overrides,
	};
}

export const CARD: Card = boardCard("856", {
	title: "team: land is a reviewed card's verb, not a mode exit",
	paths: ["extensions/team/actions.ts", "lib/record/workflow/land.ts"],
});

/** The words {@link CARD} earns from its title: `board:` is the scope, and no path outvotes it. */
export const SUBJECT = "merge(team): land is a reviewed card's verb, not a mode exit (#856)";

/** A card whose work is all shared helpers and whose title names no surface: the one shape the door refuses. */
export const LIB_CARD: Card = boardCard("857", {
	title: "a roster read of its own record",
	paths: ["lib/record/session/roster.ts", "lib/record/workflow/join.ts"],
});

/**
 * The verb a suite runs when it is not testing the loader: the real modules, statically imported.
 *
 * The product never does this — `land-door.ts` loads them from disk per call through `verb.ts` — and
 * a case that needs to prove *that* is `verb.test.ts`'s. Here the real code keeps a suite about the
 * landing's order from also being a suite about module loading.
 */
export const REAL_VERB: LandingVerb = { landCard, landSubject, landScopeProblem, declaredSuites, suiteFileOf };

/**
 * What a landing is handed: the card, the checkout, the review's own evidence, and the verb.
 *
 * `verb` is the one fact a scripted git cannot supply, so it comes in beside the script: a case that
 * drives the landing's decisions hands its own, and every other case takes {@link REAL_VERB}. `reviewed`
 * is the sign's evidence, and its `tree` — absent on every sign written before #1320 — is what a case
 * hands when it wants the landing's tree comparison.
 */
export function landingFor(
	card: Card,
	script: Record<string, Answer | Answer[]>,
	verb: LandingVerb = REAL_VERB,
	reviewed: { sha: string; branch: string; tree?: string } = { sha: REVIEWED, branch: "worktree-one" },
) {
	const git = fakeGit(script);
	return {
		git,
		answer: landCard({
			card,
			cwd: "/checkout",
			reviewed,
			run: git.run,
			verb,
			token: TOKEN,
		}),
	};
}

/** {@link landingFor} for {@link CARD}: the card nearly every case lands. */
export function landingWith(script: Record<string, Answer | Answer[]>, verb?: LandingVerb) {
	return landingFor(CARD, script, verb);
}
