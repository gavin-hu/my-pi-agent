#!/usr/bin/env bun
/**
 * The paired e2e runner: typecheck and run the isolated `web-e2e` and `tui-e2e` packages.
 *
 * With no argument both packages run in order; `web` or `tui` restricts the run to one. Each
 * selected package gets its own `tsc --noEmit` and then its sorted `tests/**\/*.e2e.ts` paths
 * through `bun test`, at the case budget its own config states. The decisions — what was asked
 * for and the commands it becomes — are pure functions, so `scripts/e2e.test.ts` holds them
 * without booting a browser or a terminal.
 */

import { spawnSync as nodeSpawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, posix } from "node:path";
import { CASE_TIMEOUT_MS as WEB_CASE_TIMEOUT_MS } from "../web-e2e/playwright.config.ts";
import { CASE_TIMEOUT_MS as TUI_CASE_TIMEOUT_MS } from "../tui-e2e/config.ts";

/** The two packages this surface runs. */
export type E2eTarget = "web" | "tui";

/** The packages in their run order. */
export const TARGETS: readonly E2eTarget[] = ["web", "tui"];

/** The one usage line an unknown argument is answered with. */
export const USAGE = "usage: bun run verify:e2e [web|tui]";

/** Where one target lives, the timeout its config owns, and its package directory. */
export const PACKAGES: Readonly<Record<E2eTarget, { dir: string; tsconfig: string; timeout: number }>> = {
	web: { dir: "web-e2e", tsconfig: "web-e2e/tsconfig.json", timeout: WEB_CASE_TIMEOUT_MS },
	tui: { dir: "tui-e2e", tsconfig: "tui-e2e/tsconfig.json", timeout: TUI_CASE_TIMEOUT_MS },
};

/** One command the runner executes, with the working directory it runs in. */
export interface E2eStep {
	command: string;
	args: string[];
	cwd: string;
}

/** What {@link selectTargets} answers: the packages to run, or the refusal. */
export type TargetSelection = { ok: true; targets: E2eTarget[] } | { ok: false; message: string };

/** Read the runner's arguments: no argument means both packages; one of `web` or `tui` narrows. */
export function selectTargets(argv: readonly string[]): TargetSelection {
	if (argv.length === 0) return { ok: true, targets: [...TARGETS] };
	if (argv.length > 1) {
		return { ok: false, message: `expected at most one package, got ${argv.length} — ${USAGE}` };
	}
	const arg = argv[0];
	if (arg === "web" || arg === "tui") return { ok: true, targets: [arg] };
	return { ok: false, message: `unknown package ${JSON.stringify(arg ?? "")} — ${USAGE}` };
}

/**
 * The `*.e2e.ts` files under a package's `tests/` directory, sorted and package-relative.
 *
 * Root `bun test` discovers only `*.test.*` and `*.spec.*`, so these files are named to stay out
 * of the root gate and are passed explicitly by this runner.
 */
export function discoverFiles(packageDir: string, testsDir = "tests"): string[] {
	const found: string[] = [];
	const walk = (relativeDir: string): void => {
		const absoluteDir = join(packageDir, relativeDir);
		for (const entry of readdirSync(absoluteDir, { withFileTypes: true })) {
			const relativePath = posix.join(relativeDir.split("\\").join("/"), entry.name);
			if (entry.isDirectory()) {
				walk(relativePath);
			} else if (entry.isFile() && entry.name.endsWith(".e2e.ts")) {
				found.push(relativePath);
			}
		}
	};
	walk(testsDir);
	return found.sort();
}

/** The commands one package needs: typecheck at the root, then its sorted e2e files with `bun test`. */
export function buildSteps(
	targets: readonly E2eTarget[],
	options: { root: string; files: Record<E2eTarget, readonly string[]>; tsc?: readonly string[] },
): E2eStep[] {
	const tsc = options.tsc ?? [process.execPath, join(options.root, "node_modules", "typescript", "bin", "tsc")];
	const steps: E2eStep[] = [];
	for (const target of targets) {
		const pkg = PACKAGES[target];
		const files = [...options.files[target]].sort().map((file) => (file.startsWith("./") ? file : `./${file}`));
		steps.push({
			command: tsc[0] ?? process.execPath,
			args: [...tsc.slice(1), "--noEmit", "-p", pkg.tsconfig],
			cwd: options.root,
		});
		steps.push({
			command: process.execPath,
			args: ["test", `--timeout=${pkg.timeout}`, ...files],
			cwd: join(options.root, pkg.dir),
		});
	}
	return steps;
}

/** Run one step, inheriting stdio so a failure prints where a reader sees it. */
function executeStep(step: E2eStep): number {
	const result = nodeSpawnSync(step.command, step.args, { cwd: step.cwd, stdio: "inherit" });
	if (result.error !== undefined) {
		console.error(`e2e: could not start ${step.command}: ${result.error.message}`);
		return 1;
	}
	return result.status ?? 1;
}

/** What {@link run} needs, with the process seams a test drives. */
export interface RunOptions {
	root?: string;
	stderr?: (line: string) => void;
	execute?: (step: E2eStep) => number;
}

/** The runner's whole body, returning the process exit code. */
export function run(argv: readonly string[], options: RunOptions = {}): number {
	const selection = selectTargets(argv);
	if (!selection.ok) {
		(options.stderr ?? ((line) => console.error(line)))(selection.message);
		return 2;
	}
	const root = options.root ?? join(import.meta.dir, "..");
	const execute = options.execute ?? executeStep;
	for (const target of selection.targets) {
		const pkg = PACKAGES[target];
		const packageDir = join(root, pkg.dir);
		const files = discoverFiles(packageDir);
		if (files.length === 0) {
			(options.stderr ?? ((line) => console.error(line)))(`e2e: no *.e2e.ts files under ${pkg.dir}/tests`);
			return 1;
		}
		const steps = buildSteps([target], {
			root,
			files: { web: target === "web" ? files : [], tui: target === "tui" ? files : [] },
		});
		for (const step of steps) {
			const code = execute(step);
			if (code !== 0) return code;
		}
	}
	return 0;
}

if (import.meta.main) process.exit(run(process.argv.slice(2)));
