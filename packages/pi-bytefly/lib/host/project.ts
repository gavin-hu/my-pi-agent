/**
 * Read-only project probes: repository facts, the instruction file at the root, and a check command
 * a manifest already states. No function here writes, and a directory outside a repository spawns
 * nothing.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { asRecord } from "../base/value.ts";
import type { ProjectCheck, ProjectRepo } from "../base/project.ts";
import { projectDocumentRoot } from "./config.ts";
import { defaultBranch, repoStateFor, type RepoStateProbeOptions } from "./git/read.ts";
import { createExecRunner } from "./git/runner.ts";

/** The instruction files Pi loads, in the order it chooses the first that exists. */
export const INSTRUCTION_FILES = ["AGENTS.override.md", "AGENTS.md", "AGENTS.MD", "CLAUDE.md", "CLAUDE.MD"] as const;

/** The first instruction file at the project root, or undefined when none exists. */
export function instructionFileAt(cwd: string): string | undefined {
	const root = projectDocumentRoot(cwd);
	for (const name of INSTRUCTION_FILES) {
		const path = join(root, name);
		if (existsSync(path)) return path;
	}
	return undefined;
}

/**
 * The repository facts of `cwd`: outside, unborn, a commit-bearing repository, or no runnable git,
 * plus the branch HEAD names and the repository's default branch when one resolves.
 */
export async function probeRepo(
	pi: Pick<ExtensionAPI, "exec">,
	cwd: string,
	options: RepoStateProbeOptions = {},
): Promise<ProjectRepo> {
	const state = await repoStateFor(pi, cwd, options);
	if (state.kind === "none" || state.kind === "no-git") return { kind: state.kind };
	const root = state.root ?? cwd;
	const run = createExecRunner(pi);
	const [def, symbolic] = await Promise.all([
		defaultBranch(run, root, { fallback: true }).catch(() => undefined),
		state.branch === undefined
			? run(["symbolic-ref", "--quiet", "--short", "HEAD"], { cwd: root })
					.then((result) => (result.code === 0 ? result.stdout.trim() || undefined : undefined))
					.catch(() => undefined)
			: Promise.resolve(state.branch),
	]);
	return {
		kind: state.kind,
		root,
		...(symbolic === undefined ? {} : { branch: symbolic }),
		...(def === undefined ? {} : { defaultBranch: def }),
		...(state.inWorktree === true ? { inWorktree: true } : {}),
	};
}

/** The package manager a manifest or lockfile names, defaulting to npm. */
export function packageManagerAt(root: string, pkg?: Record<string, unknown>): string {
	const declared = typeof pkg?.packageManager === "string" ? pkg.packageManager.trim() : "";
	const name = declared.split("@")[0];
	if (name === "bun" || name === "pnpm" || name === "yarn" || name === "npm") return name;
	if (existsSync(join(root, "bun.lock")) || existsSync(join(root, "bun.lockb"))) return "bun";
	if (existsSync(join(root, "pnpm-lock.yaml"))) return "pnpm";
	if (existsSync(join(root, "yarn.lock"))) return "yarn";
	return "npm";
}

/** The script order a fresh project's check falls on, most complete first. */
export const CHECK_SCRIPTS = ["check", "test", "typecheck", "build"] as const;

/** Detect a check command from a manifest or Makefile target; every answer is an unrecorded suggestion. */
export function detectCheckCommand(cwd: string): ProjectCheck | undefined {
	const root = projectDocumentRoot(cwd);
	const pkgPath = join(root, "package.json");
	if (existsSync(pkgPath)) {
		try {
			const pkg = asRecord(JSON.parse(readFileSync(pkgPath, "utf8")));
			const scripts = asRecord(pkg?.scripts);
			if (scripts) {
				const manager = packageManagerAt(root, pkg);
				for (const name of CHECK_SCRIPTS) {
					const value = scripts[name];
					if (typeof value === "string" && value.trim() !== "") {
						return { command: `${manager} run ${name}`, source: "package.json", recorded: false };
					}
				}
			}
		} catch {
			// A malformed manifest states no command; the next source is still read.
		}
	}
	const makefile = join(root, "Makefile");
	if (existsSync(makefile)) {
		try {
			const text = readFileSync(makefile, "utf8");
			for (const target of ["check", "test"] as const) {
				if (new RegExp(`^${target}:`, "m").test(text)) {
					return { command: `make ${target}`, source: "Makefile", recorded: false };
				}
			}
		} catch {
			// Same as a malformed manifest: no command from this file.
		}
	}
	if (existsSync(join(root, "Cargo.toml"))) {
		return { command: "cargo test", source: "Cargo.toml", recorded: false };
	}
	if (existsSync(join(root, "go.mod"))) {
		return { command: "go test ./...", source: "go.mod", recorded: false };
	}
	const denoPath = join(root, "deno.json");
	if (existsSync(denoPath)) {
		try {
			const config = asRecord(JSON.parse(readFileSync(denoPath, "utf8")));
			const tasks = asRecord(config?.tasks);
			if (tasks) {
				for (const name of CHECK_SCRIPTS) {
					const value = tasks[name];
					if (typeof value === "string" && value.trim() !== "") {
						return { command: `deno task ${name}`, source: "deno.json", recorded: false };
					}
				}
			}
			return { command: "deno test", source: "deno.json", recorded: false };
		} catch {
			// A malformed deno.json states no command; the next source is still read.
		}
	}
	const pyprojectPath = join(root, "pyproject.toml");
	if (existsSync(pyprojectPath)) {
		try {
			if (/\bpytest\b/.test(readFileSync(pyprojectPath, "utf8"))) {
				return { command: "pytest", source: "pyproject.toml", recorded: false };
			}
		} catch {
			// An unreadable pyproject.toml states no command.
		}
	}
	return undefined;
}
