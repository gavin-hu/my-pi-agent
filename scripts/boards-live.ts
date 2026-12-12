#!/usr/bin/env bun
/**
 * The live sweep: every docked board, opened in a real terminal, at the heights where the frame's
 * bottom is the first thing to go.
 *
 * A suite draws a frame; it cannot see a **slot**. Pi mounts a screen in the dock's editor slot and
 * draws the pack's bar under it, so a screen priced from the terminal overruns by the bar's height
 * and loses its own bottom — the hint row and the closing rule. `scripts/screens` cannot catch that
 * either, because its fixtures place a frame and no dock. So this drives the built package in tmux:
 * one board per capture, every place via `Tab`, and four assertions per capture:
 *
 *   1. the title rule names the place (`Mails · Mail`), so the accent is not the only mark;
 *   2. the hint row is the line above the closing rule;
 *   3. the closing rule is the last line the frame draws;
 *   4. exactly `bar` lines follow it — bytefly's two — or, with `--no-chrome`, exactly the host's
 *      own rows: two, and three while a chip is up (`--chip`).
 *
 * The chipped run is the one a pack without bytefly loses rows to: Pi folds every extension
 * `setStatus` into one row under its own two, and a screen priced without it draws over the
 * closing rule. `--chip` raises a chip this sweep can name (plan mode's), so the failure is
 * reproducible rather than a fact about whatever else happens to be up on the machine (#1401).
 *
 * Exits non-zero and lists every miss, so it can stand as a card's verify.
 *
 * Usage:
 *   bun run verify:boards                 # 36, 24 and 18 rows at 120 columns
 *   bun run verify:boards --heights 30    # one height
 *   bun run verify:boards --no-chrome     # bytefly's chrome off: the slot is the terminal
 *   bun run verify:boards --no-chrome --chip  # bytefly off, plan mode's chip up
 *   bun run verify:boards --resize        # shrink the terminal under an open board
 */

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { FOOTER_ROWS } from "@gavin-hu/pi-bytefly/extensions/bytefly/index.ts";

const SESSION = "boards-live";
const COLUMNS = 120;
const OUT = join(process.env.TMPDIR ?? "/tmp", "boards-live");

/** One board: the command that opens it, and how many places `Tab` reaches. */
interface Board {
	name: string;
	command: string;
	places: number;
	/** The word its title rule carries: the screen's name, or its name and place. */
	title: string;
}

const BOARDS: readonly Board[] = [
	{ name: "plans", command: "/plans", places: 4, title: "Plans · " },
	{ name: "jobs", command: "/jobs", places: 4, title: "Jobs · " },
	{ name: "sessions", command: "/mails", places: 3, title: "Mails · " },
	{ name: "memory", command: "/memory", places: 3, title: "Memory · " },
	{ name: "worktree", command: "/worktree", places: 1, title: "Worktrees" },
	{ name: "bytefly", command: "/bytefly", places: 3, title: "Bytefly · " },
	{ name: "watchers", command: "/watchers", places: 1, title: "Watchers" },
	{ name: "todos", command: "/todos", places: 1, title: "Todos" },
	{ name: "context", command: "/context", places: 1, title: "Context" },
];

/** The extensions the sweep loads: one `-e` each, and nothing discovered, so the run is the tree's. */
const EXTENSIONS = ["plan", "job", "session-bus", "memory", "rewind", "worktree", "bytefly", "todo", "context"];

/** A full-width rule: the kit's rule fill, repeated, so a capture is compared with the glyph the frame draws. */
const RULE = new RegExp(`^${GLYPHS.ruleFill}{20,}$`);
/** Every character a rule may be made of, for stripping a title rule down to its fill. */
const NOT_RULE_FILL = new RegExp(`[^${GLYPHS.ruleFill}]`, "g");
/**
 * The rows the host draws under a docked screen while a chip is up: its own path and status rows,
 * plus the one row Pi folds every extension `setStatus` into — `dock.ts`'s `HOST_FOOTER_ROWS` and
 * the status row it prices (#1401).
 */
const HOST_ROWS_WITH_CHIP = 3;

/** Run one tmux command, and fail loudly if tmux itself cannot be reached. */
function tmux(...args: string[]): string {
	const run = spawnSync("tmux", args, { encoding: "utf8" });
	if (run.error !== undefined) {
		throw new Error(`tmux is required for the live sweep: ${run.error.message}`);
	}
	return run.stdout;
}

/** The pane as lines, with trailing blanks trimmed so a comparison is about content. */
function capture(): string[] {
	return tmux("capture-pane", "-p", "-t", SESSION)
		.split("\n")
		.map((line) => line.replace(/\s+$/, ""));
}

/** Open a session of `rows` rows and start the pack in it, with a chip up when `chip` asks for one. */
function startSession(rows: number, chrome: boolean, chip: boolean): void {
	tmux("kill-session", "-t", SESSION);
	// `--no-chrome` is bytefly not loaded at all: nothing is registered below the editor slot, so the
	// slot is the terminal less the host's rows and the dock's own edge — the case a constant cannot
	// express. `--chip` starts in plan mode, whose chip is the pack's own and is up before any board
	// opens, so the third host row is a fact of the run rather than of the machine.
	const names = chrome ? EXTENSIONS : EXTENSIONS.filter((name) => name !== "bytefly");
	const extensions = names.map((name) => "-e ./extensions/" + name + "/index.ts").join(" ");
	tmux("new-session", "-d", "-s", SESSION, "-x", String(COLUMNS), "-y", String(rows));
	tmux("send-keys", "-t", SESSION, "pi -ne --no-session " + (chip ? "--plan " : "") + extensions, "Enter");
	// Startup draws the header, the hints and the first frame; six seconds is the floor on a cold tree.
	sleep(9000);
}

function sleep(ms: number): void {
	Bun.sleepSync(ms);
}

/** One capture's verdict: the four assertions, in the words a reader would use. */
function check(
	board: Board,
	lines: readonly string[],
	bar: number | undefined,
	hostRows: number | undefined,
): string[] {
	const misses: string[] = [];
	let ruleAt = -1;
	for (let at = lines.length - 1; at >= 0; at--) {
		if (RULE.test(lines[at] ?? "")) {
			ruleAt = at;
			break;
		}
	}
	if (ruleAt < 0) {
		misses.push("no closing rule");
		return misses;
	}
	const titleAt = lines.findIndex((line) => line.includes(board.title) && RULE.test(line.replace(NOT_RULE_FILL, "")));
	if (titleAt < 0 || titleAt > ruleAt) misses.push(`title rule does not name ${JSON.stringify(board.title)}`);
	const hint = lines[ruleAt - 1] ?? "";
	if (!/\bEsc\b/.test(hint)) misses.push("the hint row is missing above the closing rule");
	const after = lines.slice(ruleAt + 1).filter((line) => line.trim() !== "");
	// With bytefly's bar out of the picture Pi draws its own rows under the dock: the bar's count is
	// bytefly's, and the host's is a run of the sweep's own — two, or three while a chip is up.
	if (bar !== undefined && after.length !== bar) {
		misses.push(`${after.length} lines under the closing rule, expected ${bar}`);
	}
	if (hostRows !== undefined && after.length !== hostRows) {
		misses.push(`${after.length} lines under the closing rule, expected the host's ${hostRows} while a chip is up`);
	}
	return misses;
}

/** Open one board and capture every place it has. */
function sweep(board: Board, bar: number | undefined, hostRows: number | undefined, misses: string[]): void {
	tmux("send-keys", "-t", SESSION, "Escape");
	sleep(400);
	tmux("send-keys", "-t", SESSION, board.command, "Enter");
	sleep(2500);
	for (let place = 0; place < board.places; place++) {
		const lines = capture();
		writeFileSync(join(OUT, `${board.name}-p${place}.txt`), lines.join("\n"));
		for (const miss of check(board, lines, bar, hostRows)) misses.push(`${board.name} place ${place + 1}: ${miss}`);
		tmux("send-keys", "-t", SESSION, "Tab");
		sleep(900);
	}
}

/** The terminal shrinks under an open board: the slot is re-read, so the rule must survive. */
function resizeSweep(bar: number | undefined, hostRows: number | undefined, misses: string[]): void {
	const board = BOARDS.find((one) => one.name === "jobs") as Board;
	tmux("send-keys", "-t", SESSION, board.command, "Enter");
	sleep(2500);
	for (const rows of [18, 24, 36]) {
		tmux("resize-window", "-t", SESSION, "-y", String(rows));
		sleep(900);
		const lines = capture();
		writeFileSync(join(OUT, `resize-${rows}.txt`), lines.join("\n"));
		for (const miss of check(board, lines, bar, hostRows)) misses.push(`resize to ${rows} rows: ${miss}`);
	}
}

/** One height's sweep: the rows it opened, and what it missed. */
export interface Run {
	rows: number;
	misses: string[];
}

/**
 * What a sweep reports: a line per height, then each height's own misses under it.
 *
 * One list per height, never one list that grows: a miss at 36 rows is not a miss at 24, and the
 * report that appended them all together printed the tall height's failures again under every
 * shorter one, climbing 4 → 9 → 14 while the exit code stayed right.
 */
export function reportOf(runs: readonly Run[]): string[] {
	const lines = runs.map(({ rows, misses }) =>
		misses.length === 0 ? `${rows} rows: every board ends on its rule` : `${rows} rows: ${misses.length} miss(es)`,
	);
	for (const { rows, misses } of runs) {
		if (misses.length === 0) continue;
		lines.push(`${rows} rows missed:`);
		for (const miss of misses) lines.push(`  ${miss}`);
	}
	return lines;
}

/** Whether any height missed, which is what the exit code says. */
export function anyMissed(runs: readonly Run[]): boolean {
	return runs.some(({ misses }) => misses.length > 0);
}

function main(): void {
	const args = process.argv.slice(2);
	const chrome = !args.includes("--no-chrome");
	const chip = args.includes("--chip");
	if (chip && chrome) {
		console.error("--chip measures the rows below a docked screen without bytefly's bar: pass --no-chrome too");
		process.exit(2);
	}
	const bar = chrome ? FOOTER_ROWS : undefined;
	// The bar replaces the host's rows whole, chip or no chip, so only the bar-less run prices the
	// host's — and only when a chip is asked for, since an ambient chip the sweep did not raise is
	// not a fact it can assert against.
	const hostRows = chrome ? undefined : chip ? HOST_ROWS_WITH_CHIP : undefined;
	const heightsArg = args.indexOf("--heights");
	const heights = heightsArg >= 0 ? [Number(args[heightsArg + 1])] : args.includes("--resize") ? [36] : [36, 24, 18];
	mkdirSync(OUT, { recursive: true });
	const boards = chrome ? BOARDS : BOARDS.filter((board) => board.name !== "bytefly");
	const runs: Run[] = [];
	for (const rows of heights) {
		const misses: string[] = [];
		startSession(rows, chrome, chip);
		if (args.includes("--resize")) resizeSweep(bar, hostRows, misses);
		else for (const board of boards) sweep(board, bar, hostRows, misses);
		tmux("kill-session", "-t", SESSION);
		runs.push({ rows, misses });
	}
	for (const line of reportOf(runs)) console.log(line);
	if (anyMissed(runs)) {
		console.error(`captures are in ${OUT}`);
		process.exit(1);
	}
	// A capture is only evidence if it exists: say where a reader can look.
	const first = join(OUT, "plans-p0.txt");
	console.log(
		`ok — ${heights.join(", ")} rows, bar ${bar ?? (chip ? "none, the host's 3 with a chip up" : "the host's")}; captures in ${OUT}`,
	);
	if (readFileSync(first, "utf8").trim() === "") console.error(`${first} is empty`);
}

// Imported by `scripts/boards-live.test.ts` for its report, which is a pure reading of the runs.
if (import.meta.main) main();
