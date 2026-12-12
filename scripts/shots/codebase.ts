/**
 * Screenshot the codebase page — the tree, the diff, or one file's text — with headless Chrome.
 *
 * One page, three drawings, one fixture: a throwaway repository built in a temporary directory and
 * served through the shipped page — the same mount, routes, bundle and stylesheet a `/code`
 * serves. The diff and the file view post two comments through the real write route, so the images
 * show a review rather than an empty page, and the tree is the same repository read as files. The
 * fixture's names are invented, so no image describes a real checkout.
 *
 *   bun run capture:codebase [-o out.png] [--width 1280] [--scale 2]
 *     [--theme light|dark] [--wait 8000] [--view browse|review|file]
 *
 * Output defaults to `codebase-browse.png` in the working directory, and to `codebase-review.png`
 * or `codebase-file.png` for the other two views. `PI_CHROME` selects a Chrome or Chromium other
 * than the macOS default.
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DEFAULT_REVIEW_CONFIG } from "@gavin-hu/pi-bytefly-code/extensions/codebase/config/review.ts";
import { newHref, wholeHref } from "@gavin-hu/pi-bytefly-code/extensions/codebase/transport/review/links.ts";
import {
	createReviewCurrent,
	type ReviewCurrent,
} from "@gavin-hu/pi-bytefly-code/extensions/codebase/transport/review/current.ts";
import { createReviewStore } from "@gavin-hu/pi-bytefly-code/extensions/codebase/comment/store.ts";
import { heldReview, openPage } from "@gavin-hu/pi-bytefly-code/extensions/codebase/page.ts";
import { DEFAULT_CONFIG } from "@gavin-hu/pi-bytefly-code/extensions/codebase/config/browse.ts";
import { BROWSE, REVIEW, viewHref } from "@gavin-hu/pi-bytefly-code/extensions/codebase/shell/views.ts";
import { presetScope } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/scope.ts";
import { testMountSource } from "../../test/helpers/serve.ts";
import { ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { type PageShotOptions, capturePage } from "../capture/page.ts";
import { parseShotArgs, runCli } from "../cli.ts";

/** Which drawing of the one page a shot photographs: the tree, the diff, or one file's text. */
export type ShotPage = "browse" | "review" | "file";

/** CLI options after parsing. */
export interface ShotOptions extends PageShotOptions {
	page: ShotPage;
}

/**
 * The output each drawing writes by default: three shots of one page, named for it.
 *
 * A shot is named for the page and the drawing it shows, because the three sit together in
 * `assets/screens/` and a reader who has the tree in hand is looking for the diff beside it.
 */
const DEFAULT_OUT: Readonly<Record<ShotPage, string>> = {
	browse: "codebase-browse.png",
	review: "codebase-review.png",
	file: "codebase-file.png",
};

/** Parse the command line; throws a message the caller prints as usage. */
export function parseArgs(argv: string[]): ShotOptions {
	const parsed = parseShotArgs(argv, { out: "", scale: 2, maxPositional: 0, extraFlags: ["--view"] });
	const page = parsed.values["--view"] ?? "browse";
	if (page !== "browse" && page !== "review" && page !== "file") {
		throw new Error(`unknown view "${page}": --view takes browse, review or file`);
	}
	return {
		page,
		out: resolve(parsed.out || DEFAULT_OUT[page]),
		width: parsed.width,
		scale: parsed.scale,
		theme: parsed.theme,
		waitMs: parsed.waitMs,
	};
}

/** The base every capture starts from: one file, committed. */
const GATEWAY = `import { serve } from "@gavin-hu/pi-bytefly-team/extensions/team/transport/server.ts";

/** Start the gateway on the configured port. */
export function start(port: number): void {
  serve({ port, routes: [] });
}
`;

/** The branch the review reads: a guard added to `start`, and a new module. */
const GATEWAY_AFTER = `import { serve } from "@gavin-hu/pi-bytefly-team/extensions/team/transport/server.ts";
import { limitOf } from "@gavin-hu/pi-bytefly-team/extensions/team/card/limits.ts";

/** Start the gateway on the configured port. */
export function start(port: number): void {
  const limit = limitOf(port);
  if (limit === 0) throw new RangeError("the gateway needs a port");
  serve({ port, routes: [], limit });
}
`;

const LIMITS = `/** The largest request the gateway accepts on a port. */
export function limitOf(port: number): number {
  return port < 1024 ? 0 : 1024;
}
`;

/** Run git in the fixture, with an identity of its own so no config is needed. */
function git(cwd: string, args: string[]): void {
	execFileSync("git", args, {
		cwd,
		stdio: "ignore",
		env: {
			...process.env,
			GIT_AUTHOR_NAME: "Aurora",
			GIT_AUTHOR_EMAIL: "aurora@example.com",
			GIT_COMMITTER_NAME: "Aurora",
			GIT_COMMITTER_EMAIL: "aurora@example.com",
			GIT_CONFIG_COUNT: "1",
			GIT_CONFIG_KEY_0: "core.autocrlf",
			GIT_CONFIG_VALUE_0: "false",
		},
	});
}

/** The fixture repository: `main` with one file, and a branch that changes two. */
export function buildFixture(): string {
	// A fixture is not a session: the worktree override is the environment's answer about which tree a
	// *session* is in, and a capture's page is served from the tree this function builds. Left in place it
	// stands in for the fixture, because `createReviewCurrent`'s place resolves the directory it is given
	// through `effectiveRealCwd` — so the run would photograph whatever checkout the session was in, and
	// die later on a comment the wrong diff cannot anchor (#927).
	delete process.env[ENV_ROOT];
	const scratch = mkdtempSync(join(tmpdir(), "pi-codebase-shot-"));
	// The served root is a project inside the scratch directory, not the scratch directory itself: the
	// page prints the path it serves in its header and its footer, and a screenshot whose subject is
	// `pi-codebase-shot-WexszX` names the harness rather than the project it is meant to show.
	const dir = join(scratch, "aurora");
	mkdirSync(dir, { recursive: true });
	git(dir, ["init", "-q", "-b", "main"]);
	// One small project rather than three loose files: the tree drawing is one of the three screens, and
	// a flat root reads as a scratch directory however good the page around it is.
	mkdirSync(join(dir, "src"), { recursive: true });
	mkdirSync(join(dir, "docs"), { recursive: true });
	writeFileSync(join(dir, "README.md"), "# Aurora Gateway\n\nOne binary, one config file, no plugins.\n");
	writeFileSync(
		join(dir, "src", "limits.ts"),
		"/** The largest request the gateway accepts on a port. */\nexport function limitOf(port: number): number {\n  return port < 1024 ? 0 : 1024;\n}\n",
	);
	writeFileSync(join(dir, "docs", "serve.md"), "# Serving\n\nThe port sets the limit.\n");
	writeFileSync(join(dir, "gateway.ts"), GATEWAY);
	git(dir, ["add", "."]);
	git(dir, ["commit", "-qm", "the gateway skeleton"]);
	git(dir, ["checkout", "-q", "-b", "serve-limits"]);
	writeFileSync(join(dir, "gateway.ts"), GATEWAY_AFTER);
	writeFileSync(join(dir, "limits.ts"), LIMITS);
	writeFileSync(
		join(dir, "README.md"),
		"# Aurora Gateway\n\nOne binary, one config file, no plugins.\nThe port sets the limit.\n",
	);
	git(dir, ["add", "."]);
	git(dir, ["commit", "-qm", "refuse a port the gateway cannot serve"]);
	return dir;
}

/** Post one write through the page's real route on the socket it serves. */
async function post(page: { url: string }, path: string, body: unknown): Promise<void> {
	const response = await fetch(new URL(`${viewHref(REVIEW)}${path}`, page.url), {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
	});
	if (!response.ok) throw new Error(`the fixture write was refused: ${await response.text()}`);
}

/** The review the shot draws from `dir`: the fixture's own checkout, and the page's one store. */
export function fixtureReview(dir: string): { store: ReturnType<typeof createReviewStore>; current: ReviewCurrent } {
	const exec = async (command: string, args: string[], callOptions: { cwd?: string } = {}) => {
		try {
			const stdout = execFileSync(command, args, { cwd: callOptions.cwd ?? dir, encoding: "utf-8" });
			return { stdout, stderr: "", code: 0, killed: false, truncated: false };
		} catch (error) {
			const failure = error as { stdout?: string; stderr?: string; status?: number };
			return {
				stdout: failure.stdout ?? "",
				stderr: failure.stderr ?? "",
				code: failure.status ?? 1,
				killed: false,
				truncated: false,
			};
		}
	};
	const store = createReviewStore();
	const current = createReviewCurrent({
		store,
		exec: { exec },
		config: { ...DEFAULT_REVIEW_CONFIG, base: "main", maxFiles: 20, maxDiffLines: 400 },
		cwd: () => dir,
	});
	return { store, current };
}

/** The file the file view reads, and the line the second comment names: where the frame lands. */
const FILE = "gateway.ts";
const FILE_LINE = 6;

/**
 * The marks a drawn review page carries — the state island, a file rail, a comment thread — as the
 * list of the ones that are missing.
 *
 * A refusal page draws none of them, and `readyWhen` resolving `false` at its timeout cannot fail a
 * capture: `captureFullPage` photographs anyway. So one expression per page is what `ready` waits on
 * and what the `before` step throws on, and neither can drift from the other (#1472).
 */
const MISSING_REVIEW = `(function () {
	var missing = [];
	if (!document.getElementById("rv-data")) missing.push("the state island");
	if (!document.querySelector(".cb-rail-row")) missing.push("the file rail");
	if (!document.querySelector(".rv-thread")) missing.push("the comment thread");
	return missing;
})()`;

/**
 * The tree's marks: its rows, and the one control the rail's foot carries.
 *
 * A page whose client never booted draws neither, and a refusal page draws the shell with no tree
 * in it — so the rows are the load-bearing mark, not the sidebar's box.
 */
const MISSING_BROWSE = `(function () {
	var missing = [];
	if (!document.querySelector("nav.bf-tree .cb-rail-row")) missing.push("the tree's rows");
	if (!document.getElementById("fold-all")) missing.push("the fold control");
	return missing;
})()`;

/**
 * The file view's marks: the document's own box, and the row the address lands on.
 *
 * The landing row is the load-bearing one. A page that lost it still reads as a file view, so a
 * frame without it would be published carrying an accent row it does not show — and a refusal page,
 * which draws the same document box with no rows in it, is caught by this and not by the box.
 */
/**
 * The marks that say the third shot photographed the whole-file mode: the page's island (so the page
 * is the review page, not a document beside it), the counted panel, and the row the address landed on
 * — marked by the client from `?line=`, which is the one thing a server-drawn page cannot promise.
 */
const MISSING_FILE = `(function () {
	var missing = [];
	if (!document.getElementById("rv-data")) missing.push("the state island");
	if (!document.querySelector("pre.bf-code--numbered")) missing.push("the whole file's panel");
	if (!document.querySelector('[data-at="true"]')) missing.push("the row the address lands on");
	return missing;
})()`;

/**
 * Let the page re-measure the shell it is now in.
 *
 * `EXPAND_SHELL_EXPRESSION` grows the shell to its content without a resize event, so the review
 * client keeps the tail it sized for the viewport it loaded in (`fitTail`/`measureHeads`, re-run
 * from `view/client.ts`'s `resize` listener): the shot would photograph that stale tail as an
 * empty band under the footer — 481px of canvas at 1280 wide. Two frames after the event is the
 * client's own re-measure, and the height measured after it is the document's. The file view
 * measures nothing on a resize, so it is unaffected.
 */
const SETTLE = `new Promise(function (resolve) {
	window.dispatchEvent(new Event("resize"));
	requestAnimationFrame(function () {
		requestAnimationFrame(function () { resolve(true); });
	});
})`;

/** What a shot must find in the page it asked for, per page. */
interface ServedPage {
	/** How a refusal names the page. */
	what: string;
	/** Substrings the served document must carry — the server's own markup, not the client's. */
	draws: readonly string[];
	/** Substrings it must not carry: the other page's mark, which a wrong address hands back. */
	avoids: readonly string[];
	/** The client-painted marks, which `ready` waits on and `before` throws about. */
	missing: string;
}

/**
 * The two pages a shot may photograph, and the marks that say it got the one it asked for.
 *
 * The marks are **markup**, not class names: the page inlines its whole stylesheet, so a bare
 * `rv-diff` is true of a page that draws no diff at all — the pre-flight would pass on the rules
 * that describe the body instead of the body. A tag fragment can only be there if something drew it.
 * The server's side is read the same way (`renderReviewPage` writes `rv-data`, and the pane writes
 * one of the two `<pre>` bodies; a refusal writes neither), so a wrong address is named as what it
 * answered rather than as what the picture happened to contain.
 */
const SERVED: Readonly<Record<ShotPage, ServedPage>> = {
	browse: { what: "tree page", draws: ["cb-view", "bf-tree"], avoids: ["rv-data"], missing: MISSING_BROWSE },
	review: {
		what: "review page",
		draws: ["rv-data", 'class="bf-code bf-diff'],
		avoids: ['class="bf-code bf-code--numbered'],
		missing: MISSING_REVIEW,
	},
	file: {
		what: "whole-file mode",
		draws: ["rv-data", 'class="bf-code bf-code--numbered'],
		avoids: ['class="bf-code bf-diff'],
		missing: MISSING_FILE,
	},
};

/** Refuse to photograph anything but the page the shot asked for, before any browser opens. */
async function requireServedPage(address: URL, served: ServedPage): Promise<void> {
	const answer = await fetch(address);
	const body = await answer.text();
	if (!answer.ok) {
		throw new Error(`the ${served.what} answered ${answer.status} at ${address.pathname}${address.search}`);
	}
	const absent = served.draws.filter((mark) => !body.includes(mark));
	const present = served.avoids.filter((mark) => body.includes(mark));
	if (absent.length > 0 || present.length > 0) {
		const why =
			absent.length > 0 ? `draws no ${absent.join(" or ")}` : `draws ${present.join(" and ")}, which is the other page`;
		throw new Error(`the page at ${address.pathname}${address.search} ${why}: it is not the ${served.what}`);
	}
}

/** The capture: a repository, the shipped page over it, and one PNG of the page asked for. */
export async function capture(options: ShotOptions): Promise<void> {
	const dir = buildFixture();
	const { store, current } = fixtureReview(dir);
	// The one page: the tree half is a scratch directory the shot never opens, and the diff is the
	// fixture's own store, so what is captured is what a reviewer's browser would meet.
	const outcome = await openPage({
		root: dir,
		config: DEFAULT_CONFIG,
		session: "screenshot",
		mount: testMountSource(),
		review: heldReview({ store, current }),
	});
	if (outcome.kind !== "served") {
		// The scratch directory, not the project inside it: the project is one of its children.
		rmSync(dirname(dir), { recursive: true, force: true });
		throw new Error(outcome.reason);
	}
	const page = outcome.page;
	const served = SERVED[options.page];
	const scope = presetScope("change", "main");
	if (scope === undefined) throw new Error("the change preset has no default to resolve");
	await current.openPage(scope, "change");
	const held = page.review?.store.current();
	const snapshot = await page.review?.snapshot();
	if (held === undefined || snapshot === undefined || snapshot.kind !== "snapshot") {
		throw new Error("the fixture has no diff to review");
	}
	// The pages' own address builders, never the bare mount: `page.url` names no scope, so a browser
	// opening it asks for the default pair (`baseRef → HEAD`) while this page holds `main → working
	// tree` — and a review with a draft refuses the difference (#1472). The preset keeps the tab
	// strip reading `change`, which is the view `/review` opens; the file view carries the page's
	// token so its own stream holds the review open while it is read. The tree has no scope to name:
	// its address is the page's own root, and `page.url` is the diff's when one is open.
	const address =
		options.page === "browse"
			? new URL(viewHref(BROWSE), page.url)
			: options.page === "file"
				? new URL(wholeHref(FILE, scope, "change", { line: FILE_LINE }), page.url)
				: new URL(newHref(scope, "change"), page.url);
	const ready = `${served.missing}.length === 0`;
	const drew = `(function () {
		var missing = ${served.missing};
		if (missing.length > 0) throw new Error("the ${served.what} drew no " + missing.join(", ") + "; this shot would photograph a refusal");
		return true;
	})()`;
	try {
		// The comments and the mark are the diff page's own fixture: the file view draws no thread, so
		// posting them there would only hold drafts the frame cannot show.
		if (options.page === "review") {
			const frame = { token: held.token, rev: snapshot.snapshot.fingerprint };
			await post(page, "/api/comment", {
				...frame,
				comment: {
					rel: "gateway.ts",
					line: 6,
					side: "new",
					body: "Name the bound where the caller can read it: `limitOf` returns `0`, which this reads as invalid rather than as a limit.",
				},
			});
			await post(page, "/api/comment", {
				...frame,
				comment: {
					rel: "gateway.ts",
					line: 7,
					side: "new",
					body: "The throw is right, but the sentence should name the port it refused.",
				},
			});
			await post(page, "/api/reviewed", { ...frame, rel: "limits.ts", reviewed: true });
		}
		// After the writes, never before them: a GET to a different scope with no work yet re-opens
		// the page and mints a new token, so a guard that ran first would break the writes it precedes.
		// Once the review holds a draft and a mark, a wrong scope answers 409 instead.
		await requireServedPage(address, served);
		await capturePage({
			url: address.href,
			out: options.out,
			width: options.width,
			scale: options.scale,
			theme: options.theme,
			waitMs: options.waitMs,
			ready,
			before: [drew, SETTLE],
		});
	} finally {
		await page.close();
		rmSync(dirname(dir), { recursive: true, force: true });
	}
}

const USAGE = `usage: bun run capture:codebase [-o out.png] [--width 1280] [--scale 2] [--theme light|dark] [--wait 8000] [--view browse|review|file]`;

if (import.meta.main) {
	runCli(USAGE, async () => {
		const options = parseArgs(process.argv.slice(2));
		await capture(options);
		console.log(options.out);
	});
}
