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
import { createPlanWebReview } from "@gavin-hu/pi-bytefly/extensions/plan/web.ts";
import { parseShotArgs, runCli } from "../cli.ts";
import type { HttpMount, MountSource } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import { type ServedServer, serveHttp } from "@gavin-hu/pi-bytefly/extensions/serve/serve.ts";
import { sectionDigests } from "@gavin-hu/pi-bytefly/extensions/plan/doc/digest.ts";
import { captureStore, draftSeed, samplePlan, storedPlan } from "./plan-review-capture.ts";
import { type PageShotOptions, capturePage } from "../capture/page.ts";
/** A mount source for the review page: one OS-chosen port, started on the first request. */
function testMountSource(): MountSource {
	let server: Promise<ServedServer> | undefined;
	let active = 0;
	return async (spec) => {
		server ??= serveHttp({ ports: [0] });
		const bound = await server;
		const mounted = bound.mount({
			prefix: spec.prefix,
			handler: spec.handler,
			...(spec.maxBodyBytes === undefined ? {} : { maxBodyBytes: spec.maxBodyBytes }),
			...(spec.idle === undefined ? {} : { idle: spec.idle }),
			...(spec.timer === undefined ? {} : { timer: spec.timer }),
			...(spec.retryMs === undefined ? {} : { retryMs: spec.retryMs }),
		});
		if (mounted === undefined) return { kind: "refused", reason: `${spec.prefix} is already served` };
		active += 1;
		let released = false;
		const mount: HttpMount = {
			base: mounted.base,
			origin: mounted.origin,
			port: mounted.port,
			release: async () => {
				if (released) return;
				released = true;
				try {
					await mounted.release();
				} finally {
					active -= 1;
					if (active === 0) server = undefined;
				}
			},
		};
		return { kind: "mounted", mount };
	};
}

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
	/** Preview scripts to install before the page boots, in order. */
	design: string[];
	/** A second plan the store starts serving after a pause, so the page follows a revision. */
	revision?: string;
	/** Press Save feedback before the shot, through the page's own write route. */
	save: boolean;
	/** Fail the capture unless the page shows the design's facts and no tick meter. */
	assert: boolean;
	/** A phrase the preview script selects, standing in for a reader's pointer. */
	select?: string;
	/** Which intent the preview script opens the composer with. */
	intent?: string;
}

/** How long the store serves the first plan before the revision, in milliseconds. */
const REVISION_DELAY_MS = 2500;

/** Parse the command line; throws a message the caller prints as usage. */
export function parseArgs(argv: string[]): ShotOptions {
	const parsed = parseShotArgs(argv, {
		out: "",
		scale: 2,
		maxPositional: 1,
		extraFlags: ["--as", "--draft", "--design", "--revision", "--select", "--intent"],
		extraBooleans: ["--save", "--assert"],
	});
	const plan = parsed.positional[0] ?? "";
	if (!plan) throw new Error("a plan path is required");
	const role = parsed.values["--as"] ?? "owner";
	if (role !== "owner" && role !== "viewer") throw new Error("--as must be owner or viewer");
	const draft = parsed.values["--draft"];
	if (draft !== undefined && role === "viewer") throw new Error("--draft needs a page that can write");
	if (draft !== undefined && draft.trim() === "") throw new Error("--draft needs the comment text");
	const design = (parsed.values["--design"] ?? "")
		.split(",")
		.map((one) => one.trim())
		.filter((one) => one !== "")
		.map((one) => resolve(one));
	const revision = parsed.values["--revision"];
	const planPath = resolve(plan);
	return {
		plan: planPath,
		out: resolve(parsed.out || `${basename(planPath).replace(/\.md$/i, "")}.png`),
		width: parsed.width,
		scale: parsed.scale,
		theme: parsed.theme,
		waitMs: parsed.waitMs,
		role,
		design,
		save: parsed.flags.has("--save"),
		assert: parsed.flags.has("--assert"),
		...(revision === undefined ? {} : { revision: resolve(revision) }),
		...(parsed.values["--select"] === undefined ? {} : { select: parsed.values["--select"] }),
		...(parsed.values["--intent"] === undefined ? {} : { intent: parsed.values["--intent"] }),
		...(draft === undefined ? {} : { draft }),
	};
}

/** The plan review page needs its blocks and the state chip before capture. */
const READY = `(function () {
	var state = document.getElementById("review-state");
	return document.querySelectorAll("#plan .bf-block").length > 0 &&
		!!state && /live|offline|reconnecting|saved|approved|closed/.test(state.textContent || "");
})()`;

/**
 * The sequence a preview shot needs, in the page's own words: wait for the page, press Save
 * through the page's write route, wait for the revision the server announces, then assert
 * the design. It ends by setting `__previewReady`, which is the readiness the capture waits on.
 */
const FLOW = `(async () => {
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	const until = async (fn, ms) => {
		const started = Date.now();
		while (Date.now() - started < (ms || 25000)) {
			if (fn()) return true;
			await sleep(50);
		}
		throw new Error("preview: timed out waiting for the page");
	};
	const flow = window.__previewFlow || {};
	await until(() => document.querySelectorAll("#plan .bf-block").length > 0);
	await until(() => window.__preview && window.__preview.ok);
	await sleep(500);
	if (flow.save) {
		const save = document.getElementById("save");
		if (!save) throw new Error("preview: the page has no save control");
		save.click();
		await sleep(250);
		const dialog = document.getElementById("confirm-dialog");
		const accept = document.getElementById("confirm-accept");
		if (dialog && !dialog.hidden && accept) accept.click();
		await until(() => {
			const state = (document.getElementById("review-state") || {}).textContent || "";
			return /saved|revis/i.test(state);
		});
	}
	if (flow.revision) {
		await until(() => document.getElementById("fact-proof"));
		await until(() => window.__previewArrival);
		await sleep(350);
	}
	if (flow.assert) {
		const bad = [];
		const text = document.body.textContent || "";
		if (text.includes("ticked")) bad.push("a tick meter is still on the page");
		for (const id of ["fact-proof", "fact-size", "comment-total"]) {
			if (!document.getElementById(id)) bad.push("no " + id + " fact");
		}


		if (text.includes("Plan steps")) bad.push("the rail still names plan steps");

		if (bad.length) throw new Error("preview assert: " + bad.join("; "));
	}
	window.__previewReady = true;
})().catch((error) => {
	window.__previewFailure = String(error && error.message ? error.message : error);
	throw error;
})`;

/** The scripts one preview shot installs before the page boots, in the order the harness reads them. */
function initScripts(options: ShotOptions): string[] {
	const scripts = options.design.map((file) => readFileSync(file, "utf-8"));
	const seed = {
		...(options.select === undefined ? {} : { select: options.select }),
		...(options.intent === undefined ? {} : { intent: options.intent }),
		outcomes: [
			{ outcome: "applied" },
			{ outcome: "declined", reason: "would drop the fallback path" },
			{ outcome: "applied" },
			{ outcome: "answered" },
			{ outcome: "open" },
		],
	};
	const flow = {
		save: options.save,
		revision: options.revision !== undefined,
		assert: options.assert,
		wide: options.width >= 1360,
	};
	return [
		`window.__previewSelect = ${JSON.stringify(seed.select)};`,
		`window.__previewIntent = ${JSON.stringify(seed.intent)};`,
		`window.__previewOutcomes = ${JSON.stringify(seed.outcomes)};`,
		`window.__previewFlow = ${JSON.stringify(flow)};`,
		...scripts,
		FLOW,
	];
}

/** Render one plan and capture it. */
async function capture(options: ShotOptions): Promise<void> {
	// The sample is a document a person reads; its ledger is the writer's, its notes are records, and
	// both are added here rather than spelled into the sample. See `samplePlan`.
	const plan = samplePlan(readFileSync(options.plan, "utf-8"), options.plan);
	const capture = captureStore(plan);
	// The clock starts at the first read, not at process start: the page must always load the
	// first plan, or the revision would be there before there was anything to revise.
	let firstReadAt = 0;
	// A revision is a content change the store starts serving, so the page hears it on the
	// same stream a `present` reaches it by: no paint of the arrival, the product's own path.
	const revised =
		options.revision === undefined ? undefined : storedPlan(readFileSync(options.revision, "utf-8"), plan.path);
	const store =
		revised === undefined
			? capture.store
			: {
					...capture.store,
					read: async (cwd: string, path: string) => {
						if (firstReadAt === 0) firstReadAt = Date.now();
						const current = await capture.store.read(cwd, path);
						return Date.now() - firstReadAt >= REVISION_DELAY_MS ? revised : current;
					},
				};
	// Drive the shipped review server: an in-memory store serves the file, the
	// browser opener is suppressed, and the token is fixed so the URL is stable.
	const review = createPlanWebReview(store, {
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
		// A revision needs something to be a revision of: the baseline is the text the page
		// first showed, so the server's own diff marks the blocks that moved.
		...(options.revision === undefined ? {} : { baseline: sectionDigests(plan.content), baselineText: plan.content }),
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
			ready: options.design.length === 0 ? READY : "window.__previewReady === true",
			init: [
				...(options.draft === undefined ? [] : [draftSeed(capture.content(), options.draft)]),
				...initScripts(options),
			],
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
