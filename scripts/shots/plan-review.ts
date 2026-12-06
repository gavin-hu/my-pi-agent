/**
 * Screenshot the browser plan review page with headless Chrome (dev tooling).
 *
 * Renders a plan file through the real review page — the same server, router,
 * client bundle, theme bootstrap, and Markdown renderer a browser page serves — and
 * writes a full-page PNG, so the document's layout can be checked
 * without opening a browser by hand. It is macOS-friendly (it finds Google
 * Chrome's bundle) and honours `PI_CHROME` for another Chrome or Chromium.
 *
 *   bun run capture:plan <plan.md> [-o out.png] [--width 1280]
 *     [--theme light|dark] [--scale 2] [--wait 8000] [--as owner|viewer]
 *     [--draft <text>]
 *
 * The plan path is any Markdown file; the review page, not the CLI, decides how
 * it renders. Output defaults to `<plan-stem>.png` in the working directory.
 * `--as viewer` captures the read-only page `/plan list`'s Enter opens — the review page
 * with nothing on it that writes, so `--draft` is refused there. `--draft <text>` starts
 * the tab with one unsaved comment, the state a reload produces.
 */

import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { createPlanWebReview } from "../../extensions/plan/web.ts";
import { parseShotArgs, runCli } from "../cli.ts";
import { testMountSource } from "../../test/helpers/serve.ts";
import { captureStore, draftSeed, storedPlan } from "./plan-review-capture.ts";
import { type PageShotOptions, capturePage } from "../capture/page.ts";

/** Which role's page to capture. */
export type ShotRole = "owner" | "viewer";

/** The token every capture uses, so a minted link's URL is stable in a frame. */
const TOKEN = "screenshot";

/** CLI options after parsing. */
export interface ShotOptions extends PageShotOptions {
	/** Absolute plan path. */
	plan: string;
	/** Whose page to capture: the owner's own, or the read-only view. */
	role: ShotRole;
	/** Unsaved comment to seed the tab with, which the client restores on boot. */
	draft?: string;
}

/** Parse the command line; throws a message the caller prints as usage. */
export function parseArgs(argv: string[]): ShotOptions {
	const parsed = parseShotArgs(argv, {
		out: "",
		scale: 2,
		maxPositional: 1,
		extraFlags: ["--as", "--draft"],
	});
	const plan = parsed.positional[0] ?? "";
	if (!plan) throw new Error("a plan path is required");
	const role = parsed.values["--as"] ?? "owner";
	if (role !== "owner" && role !== "viewer") throw new Error("--as must be owner or viewer");
	const draft = parsed.values["--draft"];
	if (draft !== undefined && role === "viewer") throw new Error("--draft needs a page that can write");
	if (draft !== undefined && draft.trim() === "") throw new Error("--draft needs the comment text");
	const planPath = resolve(plan);
	return {
		plan: planPath,
		out: resolve(parsed.out || `${basename(planPath).replace(/\.md$/i, "")}.png`),
		width: parsed.width,
		scale: parsed.scale,
		theme: parsed.theme,
		waitMs: parsed.waitMs,
		role,
		...(draft === undefined ? {} : { draft }),
	};
}

/** The plan review page needs its blocks and the state chip before capture. */
const READY = `(function () {
	var state = document.getElementById("review-state");
	return document.querySelectorAll("#plan .bf-block").length > 0 &&
		!!state && /connected|saved|offline/.test(state.textContent || "");
})()`;

/** Render one plan and capture it. */
async function capture(options: ShotOptions): Promise<void> {
	const plan = storedPlan(readFileSync(options.plan, "utf-8"), options.plan);
	const capture = captureStore(plan);
	// Drive the shipped review server: an in-memory store serves the file, the
	// browser opener is suppressed, and the token is fixed so the URL is stable.
	const review = createPlanWebReview(capture.store, {
		open: () => {},
		token: () => TOKEN,
		// The review mounts on a server of its own, which is what `serve` gives it at runtime.
		mount: testMountSource(),
		session: () => "screenshot",
	});
	// A view is not a review: the shipped server mints it a viewer token, and its page has no
	// control that writes, which is the whole reason to photograph it.
	const started = await review.start(process.cwd(), plan, {
		canApprove: true,
		...(options.role === "viewer" ? { mode: "view" as const } : {}),
	});
	// The seam answers a union, so the reason a prefix was refused is the arm, not a throw.
	if (started.kind === "refused") throw new Error(started.reason);
	const session = started.session;
	try {
		await capturePage({
			url: session.url,
			out: options.out,
			width: options.width,
			scale: options.scale,
			theme: options.theme,
			waitMs: options.waitMs,
			ready: READY,
			...(options.draft === undefined ? {} : { init: [draftSeed(capture.content(), options.draft)] }),
		});
	} finally {
		await session.close();
	}
}

const USAGE = `usage: bun run capture:plan <plan.md> [-o out.png] [--width 1280] [--theme light|dark] [--scale 2] [--wait 8000] [--as owner|viewer] [--draft <text>]`;

if (import.meta.main) {
	runCli(USAGE, async () => {
		const options = parseArgs(process.argv.slice(2));
		await capture(options);
		console.log(options.out);
	});
}
