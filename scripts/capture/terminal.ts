/**
 * Capture a Terminal.app window as a PNG (dev tooling).
 *
 * The macOS half of `screenshots.ts`: it opens a Terminal window running the
 * render CLI, waits for the frame to replace the shell's echo, captures the
 * window with `screencapture`, and crops Terminal's title bar off — whose last
 * segment is the capture command's own argv, which no profile switch covers.
 * The `chrome` hero is the same machinery around the fixture's whole window,
 * header and footer included.
 *
 * The frames themselves stay in `screenshots.ts`; this module takes the screen
 * it is given, so `render <name>` keeps working on any OS.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pollUntil, sleep } from "../poll.ts";
import { pageColors, repo } from "../theme.ts";
import { WINDOW_BOUNDS } from "../screens/fixtures/index.ts";
import { frameFingerprint, frameLines, recordFrame } from "../screens/frames.ts";
import { shotSize } from "../screens/surface.ts";
import type { Screen } from "../screens/index.ts";

/** A temporary Terminal profile that matches the theme's canvas, deleted after. */
const PROFILE = "PiScreenshot";
/**
 * Terminal's window title bar, in points, its light bottom edge included. The
 * capture drops it: its last segment is the foreground process's argv, which no
 * profile title switch covers and which carries this machine's paths and
 * environment. Cropping the bar alone leaves that edge — eight device pixels of
 * white along the top of a 2x capture — which reads as a bright seam once the
 * frame is scaled down, so the crop reaches past it to the frame's canvas and
 * `cropTitleBar` fails instead of shipping the band.
 */
const TITLE_BAR_POINTS = 32;

function osascript(script: string): string {
	return execFileSync("osascript", ["-e", script], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

/** The size the capture profile draws its font at. */
const FONT_POINTS = 11;

/** Create the temporary Terminal profile, unless it is already present. */
export function createProfile(): void {
	osascript(`tell application "Terminal"
		if (name of every settings set) contains "${PROFILE}" then delete settings set "${PROFILE}"
		make new settings set with properties {name:"${PROFILE}", font name:"Menlo-Regular", font size:${FONT_POINTS}, background color:{3341, 4369, 5911}, normal text color:{51657, 53713, 55769}, cursor color:{51657, 53713, 55769}, title displays device name:false, title displays shell path:false, title displays window size:false, title displays settings name:false, title displays custom title:true}
	end tell`);
}

/** Remove the temporary profile; ignore a window that still holds it. */
export function deleteProfile(): void {
	osascript(`tell application "Terminal"
		if (name of every settings set) contains "${PROFILE}" then delete settings set "${PROFILE}"
	end tell`);
}

/** Open one Terminal window running the render. */
function openWindow(name: string, ready: string, screen: Screen): void {
	const size = shotSize(screen);
	const bounds = screen.bounds ?? boundsFor(size);
	const command = `cd ${shellQuote(repo)} && ${shellQuote(process.execPath)} ${shellQuote(join(repo, "scripts", "screenshots.ts"))} render ${name} --width ${size.width} --rows ${size.rows} --hold --ready ${shellQuote(ready)}`;
	// The bounds are set before the render starts: the frame is drawn to the
	// terminal's own columns and rows, so a window resized after it would clip or
	// wrap a frame that had already measured the old geometry.
	const script = `tell application "Terminal"
		activate
		set w to do script ""
		set current settings of w to settings set "${PROFILE}"
		set bounds of front window to {${bounds.left}, ${bounds.top}, ${bounds.right}, ${bounds.bottom}}
		do script ${JSON.stringify(command)} in w
	end tell`;
	osascript(script);
}

/**
 * Poll for the window whose title the render set, so a restored or unrelated
 * Terminal window is never captured by mistake.
 */
async function waitForWindow(title: string, timeoutMs: number): Promise<number> {
	const id = await pollUntil(
		() => {
			const found = Number(
				osascript(`tell application "Terminal"
					repeat with w in windows
						if (name of w) contains ${JSON.stringify(title)} then return id of w
					end repeat
					return 0
				end tell`),
			);
			return found > 0 ? found : undefined;
		},
		{ timeoutMs, intervalMs: 150 },
	);
	if (id === undefined) throw new Error(`Could not find the window titled ${title}`);
	return id;
}

function closeWindow(id: number): void {
	try {
		osascript(`tell application "Terminal" to close (first window whose id is ${id})`);
	} catch {
		// The window already closed when its shell exited.
	}
}

function shellQuote(value: string): string {
	return `'${value.replaceAll("'", `'\\''`)}'`;
}

/**
 * The cell a Terminal window at the capture profile draws, in points.
 *
 * Measured from a real window at the profile's own 11 points: 169 columns fit 1205 points and the
 * 46-row frame came out 1322 pixels tall, so the cell is 7.13 by 14.37 — Menlo's metrics rounded
 * to the device pixel grid, which is why neither number is the 13-point cell scaled by 11/13. The
 * height is asked over on purpose: Terminal snaps a window down to whole rows, and a row short
 * scrolls the frame so the capture shows its tail, while a spare row is off the bottom of the
 * picture already (`spareBottomPoints`).
 */
const CELL = { width: 7.13, height: 16 } as const;

/** The window a frame of `size` needs, before Terminal snaps it to whole cells. */
function boundsFor(size: { width: number; rows: number }): typeof WINDOW_BOUNDS {
	const left = 80;
	const top = 80;
	// No spare row: the picture is the window, so a row of window the frame does not fill is a
	// row of the picture that says nothing — which is exactly what a blank line under the footer
	// looked like. Two spare columns stay, because the crop can shave the right edge.
	return {
		left,
		top,
		right: left + Math.ceil((size.width + 2) * CELL.width),
		bottom: top + Math.ceil(size.rows * CELL.height),
	};
}

/**
 * Refuse a window too small for the frame it holds.
 *
 * A frame drawn for more rows than the window has scrolls, and the capture then shows the tail of
 * it with the header missing — a wrong picture that looks like a right one. The numbers are
 * printed because they are the whole fix: the window and the frame disagree.
 */
function assertFits(id: number, size: { width: number; rows: number }): void {
	const bounds = windowBounds(id);
	const columns = Math.floor((bounds.right - bounds.left) / CELL.width);
	const rows = Math.floor((bounds.bottom - bounds.top) / CELL.height);
	if (columns >= size.width && rows >= size.rows) return;
	throw new Error(
		`Terminal window ${id} is ${columns}x${rows} cells and the frame is ${size.width}x${size.rows}; ` +
			"resize it in `bounds` or shrink the frame",
	);
}
function killRender(name: string): void {
	try {
		execFileSync("pkill", ["-f", `screenshots.ts render ${name} --hold`], { stdio: "ignore" });
	} catch {
		// Already gone, or pkill is unavailable; the close below still runs.
	}
}

/**
 * Wait for the render to report its first frame, and read the grid the terminal has.
 *
 * The render writes `${columns}x${rows}` there: the window Terminal snapped to, which is not
 * the grid the frame asked for. The capture crops the difference off the bottom — a window a row
 * taller than its frame is a picture with a blank row under the footer.
 */
async function waitForFile(path: string, timeoutMs: number): Promise<{ columns: number; rows: number }> {
	const reached = await pollUntil(
		() => {
			try {
				const text = readFileSync(path, "utf-8").trim();
				const [columns, rows] = text.split("x").map((part) => Number.parseInt(part, 10));
				return columns !== undefined && rows !== undefined && columns > 0 && rows > 0 ? { columns, rows } : undefined;
			} catch {
				return undefined;
			}
		},
		{ timeoutMs, intervalMs: 100 },
	);
	if (reached === undefined) throw new Error(`Timed out waiting for ${path}`);
	return reached;
}

/** A window's screen rectangle, in points. */
interface WindowBounds {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/** Read a window's bounds from Terminal, or throw rather than capture a guess. */
function windowBounds(id: number): WindowBounds {
	const raw = osascript(`tell application "Terminal" to get bounds of window id ${id}`);
	const parts = raw.split(",").map((value) => Number.parseInt(value.trim(), 10));
	const [left, top, right, bottom] = parts;
	if (parts.length !== 4 || left === undefined || top === undefined || right === undefined || bottom === undefined) {
		throw new Error(`Could not read the bounds of Terminal window ${id}: ${raw}`);
	}
	return { left, top, right, bottom };
}

/**
 * Capture a window by id, then drop its title bar.
 *
 * `screencapture -l` is the reliable capture — it reads the window's own
 * surface, so a window behind another one still comes out right — but it
 * includes the title bar, whose last segment is the foreground process's argv.
 * No Terminal profile switch suppresses that segment, and it repeats the capture
 * command's path in every image, so the strip is cut off afterwards.
 */
async function captureWindow(id: number, out: string, bottomPoints: number): Promise<void> {
	const bounds = windowBounds(id);
	const width = bounds.right - bounds.left;
	if (width <= 0) throw new Error(`Terminal window ${id} has no width`);
	const full = join(tmpdir(), `pi-screenshot-window-${id}.png`);
	let lastError: unknown;
	try {
		for (let attempt = 0; attempt < 6; attempt++) {
			try {
				execFileSync("screencapture", ["-l", String(id), "-o", "-x", full], { stdio: ["ignore", "ignore", "pipe"] });
				cropTitleBar(full, out, width, bottomPoints);
				return;
			} catch (error) {
				lastError = error;
				await sleep(300);
			}
		}
	} finally {
		rmSync(full, { force: true });
	}
	throw lastError;
}

/** Cut Terminal's title bar, and any row the frame did not fill, off a window capture. */
function cropTitleBar(source: string, out: string, windowWidth: number, bottomPoints: number): void {
	execFileSync(
		"osascript",
		[
			"-l",
			"JavaScript",
			join(import.meta.dir, "crop-title-bar.js"),
			source,
			out,
			String(windowWidth),
			String(TITLE_BAR_POINTS),
			String(bottomPoints),
			pageColors.background,
		],
		{ stdio: ["ignore", "ignore", "pipe"] },
	);
}

/**
 * How much of the window's bottom to drop, in points.
 *
 * The terminal's own grid is known (the render wrote it) and so is the window's height, so the
 * cell is the window's cropped height over its rows, and every row the frame did not fill is a
 * row to cut. Zero when the frame fills the window, which is the case a guess at the cell size
 * never reliably reached.
 */
function spareBottomPoints(
	id: number,
	frame: { width: number; rows: number },
	terminal: { columns: number; rows: number },
): number {
	if (terminal.columns < frame.width) {
		throw new Error(`the terminal is ${terminal.columns} columns and the frame is ${frame.width}; widen the window`);
	}
	if (terminal.rows < frame.rows) {
		throw new Error(`the terminal is ${terminal.rows} rows and the frame is ${frame.rows}; heighten the window`);
	}
	const bounds = windowBounds(id);
	const cropped = bounds.bottom - bounds.top - TITLE_BAR_POINTS;
	return (cropped / terminal.rows) * (terminal.rows - frame.rows);
}

export async function captureScreen(name: string, screen: Screen): Promise<void> {
	const ready = join(tmpdir(), `pi-screenshot-${name}.ready`);
	rmSync(ready, { force: true });
	openWindow(name, ready, screen);
	let id: number | undefined;
	try {
		// Capture only once the frame has replaced the shell's command echo.
		const terminal = await waitForFile(ready, 15_000);
		id = await waitForWindow(screen.title, 5_000);
		const size = shotSize(screen);
		assertFits(id, size);
		const out = join(repo, "assets", "screens", `${screen.asset}.png`);
		await captureWindow(id, out, spareBottomPoints(id, size, terminal));
		// The picture cannot prove what it shows — two captures of one frame differ
		// by antialiasing — so the frame that was on screen is recorded beside it,
		// and a renderer change nobody recaptured fails the test that reads it.
		const lines = frameLines(screen, size.width, size.rows);
		recordFrame(name, { fingerprint: frameFingerprint(lines), width: size.width, rows: lines.length });
		console.log(`assets/screens/${screen.asset}.png`);
	} finally {
		killRender(name);
		await sleep(300);
		if (id !== undefined) closeWindow(id);
		rmSync(ready, { force: true });
	}
}
