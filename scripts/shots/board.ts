/**
 * Screenshot the board page with headless Chrome (dev tooling).
 *
 * Starts the shipped `createBoardServer` over a fixture board — the same router,
 * snapshot, client bundle, and stylesheet `/team` serves — and writes full-page
 * PNGs of each of the three tabs, so the design can be reviewed as an image instead
 * of a description. Each tab is opened through its own address (`?view=`), which is
 * what a capture and a peer's link have in common, and a run whose pictures are not
 * three distinct files fails rather than writing one tab three times. Nothing here names a real checkout: the store is a temporary
 * directory and the paths are this repository's own directories.
 *
 *   bun run capture:board [--width 1280] [--scale 1] [--theme light|dark]
 *     [--wait 8000] [--out <dir>] [--dialog card]
 *
 * Output defaults to `assets/screens/board.png` and `assets/screens/team.png`; with
 * `--dialog` it writes the card dialog instead, which is how a state the page hides
 * until a click is reviewed as a picture.
 */

import { mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { parseShotArgs, runCli } from "../cli.ts";
import { type PageShotOptions, capturePage } from "../capture/page.ts";
import { serveBoardPage } from "../../test/helpers/board-page.ts";
import { takeSeat } from "@gavin-hu/pi-bytefly-team/extensions/team/card/seat-text.ts";
import { LEAD } from "../tools/fixtures/board-store.ts";
import { fixtureBoard, fixtureRoster, fixtureWaiting } from "../tools/fixtures/board-store.ts";

/**
 * The readiness expression, per tab: a row *in that tab's own panel*, which is the fact a shot needs.
 *
 * A selector that matches inside a hidden panel is not readiness: `#board-team` is one root the client
 * moves into the tab that shows it, so its rows exist while Cards is drawn, and a capture waiting on
 * them wrote the cards three times and called the files Mail and Roster (#1655). Every expression here
 * names the panel and asks it to be showing, so a capture that photographed the wrong tab times out
 * instead of writing a file.
 */
const READY: Record<"cards" | "roster" | "mail", string> = {
	cards: "!!document.querySelector('#board-view-panel-cards:not([hidden]) .board-row')",
	roster: "!!document.querySelector('#board-view-panel-roster:not([hidden]) .board-agent')",
	mail: "!!document.querySelector('#board-view-panel-mail:not([hidden]) .board-mail')",
};

/** The dialog a shot can open before it captures, so a modal is reviewed as a picture. */
export type ShotDialog = "card";

/** CLI options after parsing. */
export interface ShotOptions extends PageShotOptions {
	/** Directory the two PNGs are written to. */
	outDir: string;
	/** Capture the card dialog instead of the two tabs. */
	dialog?: ShotDialog;
}

/** Parse the command line; throws a message the caller prints as usage. */
export function parseArgs(argv: string[]): ShotOptions {
	const parsed = parseShotArgs(argv, {
		out: "assets/screens",
		scale: 1,
		extraFlags: ["--out", "--dialog"],
		maxPositional: 0,
	});
	const dialog = parsed.values["--dialog"];
	if (dialog !== undefined && dialog !== "card") throw new Error("--dialog must be card");
	return {
		outDir: resolve(parsed.values["--out"] ?? parsed.out),
		width: parsed.width,
		scale: parsed.scale,
		theme: parsed.theme,
		waitMs: parsed.waitMs,
		out: parsed.out,
		...(dialog === undefined ? {} : { dialog }),
	};
}

/**
 * The click that opens the card dialog on the fixture board.
 *
 * Card 6 and not the first card drawn: the first two are the pool's, which a reader sees in full
 * on their faces anyway, and this one carries an owner, a contract, a plan and a signed record
 * and still fits the page — a longer contract's dialog runs off the bottom of the shot.
 */
const DIALOG_OPEN: Record<ShotDialog, string> = {
	card: "document.querySelector('.board-row[data-card=\"6\"] .bf-row__title').click()",
};

/** The URL for one tab: the server's own URL already carries the token. */
function tabUrl(url: string, view: "cards" | "roster" | "mail"): string {
	return view === "cards" ? url : `${url}&view=${view}`;
}

/**
 * Refuse a run that photographed one tab twice.
 *
 * The three tab pictures shipped as one picture for a release because each file was written and looked
 * at on its own: the bytes are the cheapest answer, and a shot of a different tab cannot be a copy of
 * the one beside it.
 */
function distinct(paths: readonly string[]): void {
	const seen = new Map<string, string>();
	for (const path of paths) {
		const bytes = readFileSync(path).toString("base64");
		const twin = seen.get(bytes);
		if (twin !== undefined) {
			throw new Error(`${basename(path)} is byte-identical to ${basename(twin)}: one tab was photographed twice`);
		}
		seen.set(bytes, path);
	}
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
	const options = parseArgs(argv);
	const fixture = await fixtureBoard();
	// The page marks the row that holds the seat: the fixture's serving session takes a lease, so the
	// captured Team tab shows the `lead` chip the page draws.
	await takeSeat({
		dir: fixture.store.dir,
		lockDir: fixture.store.lockDir(),
		now: Date.now(),
		holder: { id: LEAD.id },
	});
	// A capture prints the repository and the store path, so it names the shape rather than a
	// temp directory: this is the only thing a picture needs that an assertion does not.
	const page = await serveBoardPage({
		store: fixture.store,
		now: Date.now,
		display: {
			repo: "my-pi-agent",
			root: "/Users/someone/my-pi-agent",
			where: "~/.pi/agent/repos/8872d3adda0e/team",
		},
		roster: fixtureRoster,
		waiting: () => fixtureWaiting(Date.now()),
	});
	const shots: Array<{ url: string; name: string; ready: string; before?: string[] }> =
		options.dialog === undefined
			? [
					{ url: tabUrl(page.url, "cards"), name: "board", ready: READY.cards },
					{ url: tabUrl(page.url, "roster"), name: "team", ready: READY.roster },
					{ url: tabUrl(page.url, "mail"), name: "mail", ready: READY.mail },
				]
			: [
					{
						url: tabUrl(page.url, "cards"),
						name: `${options.dialog}-dialog`,
						ready: READY.cards,
						before: [DIALOG_OPEN[options.dialog]],
					},
				];
	try {
		for (const shot of shots) {
			const out = resolve(options.outDir, `${shot.name}.png`);
			mkdirSync(dirname(out), { recursive: true });
			await capturePage({
				url: shot.url,
				out,
				width: options.width,
				scale: options.scale,
				theme: options.theme,
				waitMs: options.waitMs,
				ready: shot.ready,
				...(shot.before === undefined ? {} : { before: shot.before }),
			});
			console.log(`${shot.name}: ${out}`);
		}
		// Only a run of the tabs can be one tab twice; a dialog shot is one document by design.
		if (shots.length > 1) distinct(shots.map((shot) => resolve(options.outDir, `${shot.name}.png`)));
	} finally {
		await page.close();
		fixture.close();
	}
}

if (import.meta.main) {
	runCli(
		"usage: bun run capture:board [--out <dir>] [--width 1280] [--scale 1] [--theme light|dark] [--wait 8000] [--dialog card]",
		() => main(),
	);
}
