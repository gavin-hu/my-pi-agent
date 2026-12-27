/**
 * The landing arena sweep: only a stale directory that carries an arena's own token is ours to
 * remove. A directory a person or another tool left under `.pi/landing` is not.
 */

import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { CARD_VERSION, type Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/runner.ts";
import { landCard } from "./land.ts";
import type { LandingVerb } from "./verb.ts";

const CARD: Card = {
	v: CARD_VERSION,
	id: "7",
	title: "Landing sweeps only its own stale arenas",
	lane: "execute",
	paths: ["packages/pi-bytefly-team/extensions/team/card"],
	notes: [],
	notesDropped: 0,
	rev: 1,
	createdAt: 1,
	updatedAt: 1,
	by: "s-test",
};

const VERB: LandingVerb = {
	landCard: async () => ({ error: "not used" }),
	landSubject: () => "merge(lib): not used",
	landScopeProblem: () => undefined,
};

const OLD = new Date(0);
const HEAD = "a".repeat(40);

function landingRunner(repo: string, calls: string[][] = []): RunGit {
	return async (args) => {
		calls.push(args);
		if (args[0] === "config" && args[1] === "--get") return { stdout: "", stderr: "", code: 1 };
		if (args[0] === "rev-parse" && args.includes("--git-common-dir")) {
			return { stdout: `${repo}/.git\n`, stderr: "", code: 0 };
		}
		if (args[0] === "rev-parse" && args[1] === "HEAD") return { stdout: `${HEAD}\n`, stderr: "", code: 0 };
		if (args[0] === "rev-parse" && args.includes("--abbrev-ref")) return { stdout: "main\n", stderr: "", code: 0 };
		if (args[0] === "rev-parse" && args[1] === "feature") {
			return { stdout: "", stderr: "fatal: missing branch", code: 1 };
		}
		return { stdout: "", stderr: "", code: 0 };
	};
}

describe("the landing arena sweep", () => {
	test("removes a stale token-marked arena and leaves a token-less or fresh directory alone", async () => {
		const repo = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-landing-sweep-")));
		try {
			const root = join(repo, ".pi", "landing");
			const dead = join(root, "dead");
			const person = join(root, "person");
			const live = join(root, "live");
			for (const [path, token] of [
				[dead, "dead"],
				[person, undefined],
				[live, "live"],
			] as const) {
				mkdirSync(path, { recursive: true });
				if (token !== undefined) writeFileSync(join(path, ".pi-landing-token"), token);
			}
			utimesSync(dead, OLD, OLD);
			utimesSync(person, OLD, OLD);
			const calls: string[][] = [];
			const result = await landCard({
				card: CARD,
				cwd: repo,
				reviewed: { sha: HEAD, branch: "feature" },
				run: landingRunner(repo, calls),
				verb: VERB,
				token: "own",
			});

			expect("error" in result).toBe(true);
			expect(existsSync(dead)).toBe(false);
			expect(existsSync(person)).toBe(true);
			expect(existsSync(live)).toBe(true);
			const removed = calls.filter((args) => args[0] === "worktree" && args[1] === "remove").map((args) => args[3]);
			expect(removed).toContain(join(root, "dead").replaceAll("\\", "/"));
			expect(removed).not.toContain(join(root, "person").replaceAll("\\", "/"));
			expect(removed).not.toContain(join(root, "live").replaceAll("\\", "/"));
		} finally {
			rmSync(repo, { recursive: true, force: true });
		}
	});
});
