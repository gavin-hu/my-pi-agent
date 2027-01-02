/**
 * The landing page's shot matrix: the shipped web surfaces over this repository's own story,
 * captured in every shipped palette into `site/assets/screens/`.
 *
 * Each surface is one case that loops the four palettes (`cool`, `cool-light`, `warm`, `warm-light`)
 * over the same fixture data, so a cool/warm or dark/light pair differs only by its palette. Each shot
 * leaves the browser as WebP through a canvas encode, so the committed assets stay light. The
 * demo data is the repository itself: the plan of the page being built, files read from the tree,
 * a diff on the plan web page, a board seeded with bytefly cards, and session mail about them.
 */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Page } from "@playwright/test";
import { placeNotes } from "@gavin-hu/pi-bytefly/extensions/plan/doc/notes.ts";
import { reviewPageData } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-payload.ts";
import type { ReviewPageData } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-page.ts";
import type { PlanNote } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import type { Actor } from "@gavin-hu/pi-bytefly-team/extensions/team/board/contract.ts";
import type { BoardStore } from "@gavin-hu/pi-bytefly-team/extensions/team/card/door.ts";
import { SHOT_DPR, SHOT_VIEWPORT } from "../playwright.shots.config.ts";
import { NOW, openTeamBoard } from "../fixtures/board.ts";
import { advance } from "../fixtures/board-fixture.ts";
import { BROWSE_PAINT_MS, mountBrowse } from "../fixtures/browse.ts";
import { filedBy, landMessage, writeBusRecord } from "../fixtures/bus.ts";
import { mountReviewPage, REVIEW_PAINT_MS, type ReviewFileContent, type SeedComment } from "../fixtures/code-review.ts";
import { mountReview, REVIEW_MOUNT_BASE } from "../fixtures/plan.ts";
import { describe, expect, harness, tempDir, test } from "../fixtures/test.ts";
import { DeskPage } from "../pages/desk.page.ts";

/** The repository root, two directories up from `web-e2e/shots/`. */
const REPO = fileURLToPath(new URL("../..", import.meta.url));

/** Where the page serves its shots from. */
const OUT = join(REPO, "site", "assets", "screens");

/** The four palettes the two shipped theme files state. */
const PALETTES = [
	{ key: "cool", scheme: "dark" },
	{ key: "cool-light", scheme: "light" },
	{ key: "warm", scheme: "dark" },
	{ key: "warm-light", scheme: "light" },
] as const;

type Palette = (typeof PALETTES)[number];

/** The fixed clock the board and bus fixtures share. */
const clock = { now: () => NOW };

/** One file's text from the repository being shown. */
function repoText(rel: string): string {
	return readFileSync(join(REPO, ...rel.split("/")), "utf8");
}

/** One fresh page at the landing's shot viewport and pixel ratio. */
async function newShotPage(): Promise<Page> {
	return harness().newPage({
		viewport: SHOT_VIEWPORT,
		deviceScaleFactor: SHOT_DPR,
		reducedMotion: "reduce",
	});
}

/**
 * Put one shipped palette on the page for the capture: theme attribute, appearance, cleaned
 * storage, disabled motion and the theme toggle's glyph aligned with the appearance.
 */
async function applyPalette(page: Page, palette: Palette): Promise<void> {
	await page.emulateMedia({ colorScheme: palette.scheme, reducedMotion: "reduce" });
	await page.evaluate(
		({ key, scheme }) => {
			const view = globalThis as unknown as {
				document: {
					documentElement: {
						getAttribute(name: string): string | null;
						setAttribute(name: string, value: string): void;
						style: { setProperty(name: string, value: string): void };
					};
					head: { appendChild(node: unknown): void };
					createElement(name: string): { textContent: string | null };
					getElementById(id: string): {
						querySelector(selector: string): { textContent: string | null } | null;
						setAttribute(name: string, value: string): void;
					} | null;
					fonts?: { ready: Promise<unknown> };
				};
				sessionStorage?: { clear(): void };
				localStorage?: { clear(): void; setItem(key: string, value: string): void };
				scrollTo?: (x: number, y: number) => void;
			};
			view.sessionStorage?.clear();
			view.localStorage?.clear();
			view.localStorage?.setItem("pi-web-theme", scheme);
			const root = view.document.documentElement;
			root.setAttribute("data-theme", key);
			root.style.setProperty("color-scheme", scheme);
			const style = view.document.createElement("style");
			style.textContent =
				"*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}";
			view.document.head.appendChild(style);
			const toggle = view.document.getElementById("theme-toggle");
			const glyph = toggle?.querySelector(".theme-glyph");
			if (glyph !== null && glyph !== undefined) glyph.textContent = scheme === "light" ? "\u2600" : "\u263E";
			if (toggle !== null && toggle !== undefined) {
				const label = scheme === "light" ? "Switch to dark theme" : "Switch to light theme";
				toggle.setAttribute("aria-label", label);
				toggle.setAttribute("title", label);
			}
			view.scrollTo?.(0, 0);
			return view.document.fonts === undefined ? true : view.document.fonts.ready.then(() => true);
		},
		{ key: palette.key, scheme: palette.scheme },
	);
	await page.waitForLoadState("load");
}

/** Encode one PNG screenshot as WebP inside the browser page, so the encoder ships with Chromium. */
async function encodeWebp(page: Page, png: Buffer): Promise<Buffer> {
	const encoded = await page.evaluate(
		async ({ b64 }) => {
			const view = globalThis as unknown as {
				Image: new () => { src: string; decode(): Promise<void>; naturalWidth: number; naturalHeight: number };
				document: {
					createElement(name: string): {
						width: number;
						height: number;
						getContext(name: string): { drawImage(img: unknown, x: number, y: number): void } | null;
						toDataURL(type: string, quality?: number): string;
					};
				};
			};
			const img = new view.Image();
			img.src = `data:image/png;base64,${b64}`;
			await img.decode();
			const canvas = view.document.createElement("canvas");
			canvas.width = img.naturalWidth;
			canvas.height = img.naturalHeight;
			const ctx = canvas.getContext("2d");
			if (ctx === null) return "";
			ctx.drawImage(img, 0, 0);
			return canvas.toDataURL("image/webp", 0.85).split(",")[1] ?? "";
		},
		{ b64: png.toString("base64") },
	);
	if (encoded === "") throw new Error("canvas WebP encode returned nothing");
	return Buffer.from(encoded, "base64");
}

/** Write one surface's WebP shot for the active palette. */
async function shoot(page: Page, name: string, palette: Palette): Promise<void> {
	mkdirSync(OUT, { recursive: true });
	const png = await page.screenshot({ animations: "disabled", caret: "hide" });
	const webp = await encodeWebp(page, png);
	writeFileSync(join(OUT, `${name}-${palette.key}.webp`), webp);
}

// ---------------------------------------------------------------------------------------------
// 01 · pi-bytefly — the plan review page, showing this site's own plan.

const PLAN_PATH = "~/.pi/agent/plans/4f2a91/my-pi-agent/ship-landing-page.md";

const PLAN = `# Ship the bytefly landing page

## Goal
A single-page GitHub Pages landing that introduces the four bytefly packs, their
commands and their screenshots, served from site/ on every push to main.

— not-doing: no compatibility bundle; no invented feature claims; no light-only canvas.

## Context
The repository has no landing page, and the docs tree is gone. The shipped web surfaces
already render every screen the site needs, and their palette CSS emits every shipped
theme as a data-theme key.

— files: + \`site/index.html\` · + \`site/assets/screens/\` · + \`.github/workflows/pages.yml\`

## Alternatives
- A single HTML file with inline styles over a generated static site — because the page
  changes rarely and a build step would add moving parts.
- Four palettes over dark only — because both shipped themes state a light canvas too.

## Rules
- No external requests; system fonts only.
- Palettes come from the two shipped theme files.
- A theme switch swaps the page tokens and every screenshot together.

## Contracts
- \`site/index.html\` references each shot as \`<name>-<palette>.webp\`.
- \`html[data-theme]\` is one of cool, cool-light, warm, warm-light.
- Every pack band carries one install command and one copy button.

## Risks
- Twenty screenshots could bloat the page — guard: lazy-load below the fold and keep each under 350 KB.
- Missing hero shots could leave broken images — guard: reserve the frame and fall back to an outline.

## Verification
- [x] Four palettes swap tokens and screenshots together — run: \`bun run capture:site\`
- [ ] Format, types and tests stay green — run: \`bun run check\`
- [ ] A first-time visitor finds the install command above the fold — judged

## Steps
1. Capture the five surfaces in four palettes — gate: \`bun run capture:site\`
2. Write the page, tokens, controls and copy — gate: judged
3. Deploy site/ through GitHub Pages — gate: judged
`;

const PLAN_NOTES: readonly PlanNote[] = [
	{
		at: "2026-12-24T09:20:00.000Z",
		section: "outcome",
		quote: "A single-page GitHub Pages landing that introduces the four bytefly packs",
		text: "link the README at the top so the repo and the site point at each other",
	},
	{
		at: "2026-12-24T09:26:00.000Z",
		section: "context",
		quote: "already render every screen the site needs",
		text: "keep the shipped surfaces as the only story the page tells",
		intent: "refine",
		scope: "block",
	},
	{
		at: "2026-12-24T09:31:00.000Z",
		section: "context",
		quote: "their palette CSS emits every shipped",
		text: "should the warm shots reuse the same story as the cool ones?",
		intent: "ask",
	},
];

function planPage(): ReviewPageData {
	const data = reviewPageData({
		base: REVIEW_MOUNT_BASE,
		path: PLAN_PATH,
		content: PLAN,
		caller: { role: "owner" },
		token: "tok",
		canApprove: true,
		approval: { steps: 3, judged: 2, setsGoal: true },
	});
	return { ...data, notes: placeNotes(PLAN, PLAN_NOTES) };
}

async function captureBasePlan(): Promise<void> {
	const data = planPage();
	for (const palette of PALETTES) {
		const mount = await mountReview(data);
		const page = await newShotPage();
		try {
			await page.goto(mount.url, { waitUntil: "load" });
			await expect(page.locator("#plan .bf-block").first()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			await applyPalette(page, palette);
			await shoot(page, "base-plan", palette);
		} finally {
			await page.close().catch(() => undefined);
			await mount.close();
		}
	}
}

// ---------------------------------------------------------------------------------------------
// 02 · pi-bytefly-code — the browse surface over files read from this repository.

/** The fixed root the browse page serves; its path is printed in the page's header. */
const BROWSE_ROOT = "/tmp/my-pi-agent";

const BROWSE_FILES: readonly { rel: string; from: string }[] = [
	{ rel: ".github/workflows/ci.yml", from: ".github/workflows/ci.yml" },
	{ rel: "biome.json", from: "biome.json" },
	{ rel: "package.json", from: "package.json" },
	{ rel: "README.md", from: "README.md" },
	{ rel: "CONTRIBUTING.md", from: "CONTRIBUTING.md" },
	{ rel: "packages/pi-bytefly/package.json", from: "packages/pi-bytefly/package.json" },
	{ rel: "packages/pi-bytefly/README.md", from: "packages/pi-bytefly/README.md" },
	{ rel: "packages/pi-bytefly/extensions/goal/index.ts", from: "packages/pi-bytefly/extensions/goal/index.ts" },
	{ rel: "packages/pi-bytefly/extensions/goal/commands.ts", from: "packages/pi-bytefly/extensions/goal/commands.ts" },
	{ rel: "packages/pi-bytefly/extensions/goal/runtime.ts", from: "packages/pi-bytefly/extensions/goal/runtime.ts" },
	{ rel: "packages/pi-bytefly/extensions/goal/tools.ts", from: "packages/pi-bytefly/extensions/goal/tools.ts" },
	{ rel: "packages/pi-bytefly/extensions/memory/index.ts", from: "packages/pi-bytefly/extensions/memory/index.ts" },
	{ rel: "packages/pi-bytefly/extensions/todo/index.ts", from: "packages/pi-bytefly/extensions/todo/index.ts" },
	{ rel: "packages/pi-bytefly/extensions/todo/tools.ts", from: "packages/pi-bytefly/extensions/todo/tools.ts" },
	{ rel: "packages/pi-bytefly/extensions/plan/index.ts", from: "packages/pi-bytefly/extensions/plan/index.ts" },
	{
		rel: "packages/pi-bytefly/extensions/plan/web/web-page.ts",
		from: "packages/pi-bytefly/extensions/plan/web/web-page.ts",
	},
	{
		rel: "packages/pi-bytefly/lib/surface/web/tokens.ts",
		from: "packages/pi-bytefly/lib/surface/web/tokens.ts",
	},
	{ rel: "packages/pi-bytefly/themes/bytefly-cool.json", from: "packages/pi-bytefly/themes/bytefly-cool.json" },
	{ rel: "packages/pi-bytefly/themes/bytefly-warm.json", from: "packages/pi-bytefly/themes/bytefly-warm.json" },
	{ rel: "packages/pi-bytefly-code/package.json", from: "packages/pi-bytefly-code/package.json" },
	{
		rel: "packages/pi-bytefly-code/extensions/codebase/index.ts",
		from: "packages/pi-bytefly-code/extensions/codebase/index.ts",
	},
	{ rel: "packages/pi-bytefly-team/package.json", from: "packages/pi-bytefly-team/package.json" },
	{
		rel: "packages/pi-bytefly-team/extensions/team/view/page.ts",
		from: "packages/pi-bytefly-team/extensions/team/view/page.ts",
	},
	{ rel: "packages/pi-bytefly-wechat/package.json", from: "packages/pi-bytefly-wechat/package.json" },
	{
		rel: "packages/pi-bytefly-wechat/extensions/wechat/index.ts",
		from: "packages/pi-bytefly-wechat/extensions/wechat/index.ts",
	},
	{ rel: "web-e2e/fixtures/plan.ts", from: "web-e2e/fixtures/plan.ts" },
	{ rel: "web-e2e/playwright.config.ts", from: "web-e2e/playwright.config.ts" },
];

async function captureCodeBrowse(): Promise<void> {
	rmSync(BROWSE_ROOT, { recursive: true, force: true });
	for (const file of BROWSE_FILES) {
		const path = join(BROWSE_ROOT, ...file.rel.split("/"));
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, repoText(file.from), "utf8");
	}
	const server = await mountBrowse(BROWSE_ROOT);
	try {
		for (const palette of PALETTES) {
			const page = await newShotPage();
			try {
				const url = new URL("view/packages/pi-bytefly/extensions/goal/index.ts", server.url).toString();
				await page.goto(url, { waitUntil: "load" });
				await expect(page.locator("body.bf-app")).toBeAttached({ timeout: BROWSE_PAINT_MS });
				await expect(page.locator("pre, .bf-doc").first()).toBeVisible({ timeout: BROWSE_PAINT_MS });
				await applyPalette(page, palette);
				await shoot(page, "code-browse", palette);
			} finally {
				await page.close().catch(() => undefined);
			}
		}
	} finally {
		await server.close();
	}
}

// ---------------------------------------------------------------------------------------------
// 02 · pi-bytefly-code — the diff review page over a change to the plan review page.

const REVIEW_FILES: readonly ReviewFileContent[] = [
	{
		rel: "packages/pi-bytefly/extensions/plan/web/web-page.ts",
		lines: [
			{ kind: "hunk", text: "@@ -616,9 +616,14 @@" },
			{
				kind: "ctx",
				text: '					<span id="notes-count">0</span>',
				oldNo: 616,
				newNo: 616,
			},
			{
				kind: "add",
				text: '					<span id="notes-open"></span>',
				newNo: 617,
			},
			{
				kind: "ctx",
				text: '					<button type="button" class="bf-btn" id="note-add">+ note</button>',
				oldNo: 617,
				newNo: 618,
			},
			{ kind: "ctx", text: "				</p>", oldNo: 618, newNo: 619 },
			{ kind: "ctx", text: '				<div id="review-notes-body"></div>', oldNo: 619, newNo: 620 },
			{ kind: "hunk", text: "@@ -642,6 +647,10 @@" },
			{ kind: "ctx", text: "		function paintNotes(data: ReviewPageData): void {", oldNo: 642, newNo: 647 },
			{
				kind: "add",
				text: "			const open = data.notes.filter((n) => !n.note.outcome).length;",
				newNo: 648,
			},
			{ kind: "add", text: '			const openEl = document.getElementById("notes-open");', newNo: 649 },
			{
				kind: "add",
				text: '			if (openEl) openEl.textContent = open ? `${open} open` : "";',
				newNo: 650,
			},
			{
				kind: "ctx",
				text: '			document.getElementById("notes-count").textContent = String(data.notes.length);',
				oldNo: 643,
				newNo: 651,
			},
			{ kind: "ctx", text: "		}", oldNo: 644, newNo: 652 },
		],
	},
	{
		rel: "packages/pi-bytefly/extensions/plan/web/web-client.ts",
		lines: [
			{ kind: "hunk", text: "@@ -32,6 +32,10 @@" },
			{ kind: "ctx", text: 'import { renderPlan } from "./web-plan.ts";', oldNo: 32, newNo: 32 },
			{ kind: "ctx", text: 'import { settle } from "./web-settle.ts";', oldNo: 33, newNo: 33 },
			{
				kind: "add",
				text: 'export { openNotes } from "./web-note.ts";',
				newNo: 34,
			},
			{ kind: "ctx", text: "", oldNo: 34, newNo: 35 },
			{ kind: "ctx", text: "export function boot(): void {", oldNo: 35, newNo: 36 },
		],
	},
];

const REVIEW_COMMENTS: readonly SeedComment[] = [
	{
		rel: "packages/pi-bytefly/extensions/plan/web/web-page.ts",
		line: 617,
		side: "new",
		body: "keep the count hidden until a note is actually written",
	},
	{
		rel: "packages/pi-bytefly/extensions/plan/web/web-page.ts",
		line: 617,
		side: "new",
		body: "agreed; hidden on the empty state reads cleaner",
	},
	{
		rel: "packages/pi-bytefly/extensions/plan/web/web-page.ts",
		line: 649,
		side: "new",
		body: "null-check the element before writing, the rail can be closed",
	},
];

async function captureCodeReview(): Promise<void> {
	for (const palette of PALETTES) {
		const fixture = await mountReviewPage({ content: REVIEW_FILES }, REVIEW_COMMENTS, [], undefined, {
			repo: "my-pi-agent",
			root: "~/repo/my-pi-agent",
		});
		const page = await newShotPage();
		try {
			await page.goto(fixture.url, { waitUntil: "load" });
			await expect(page.locator("#cb-filter")).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await expect(page.locator(".rv-thread").first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await applyPalette(page, palette);
			await shoot(page, "code-review", palette);
		} finally {
			await page.close().catch(() => undefined);
			await fixture.close();
		}
	}
}

// ---------------------------------------------------------------------------------------------
// 03 · pi-bytefly-team — the board and the mails desk over one seeded repository story.

const LEAD: Actor = { id: "s-lead", label: "plan-lead" };
const GATEWAY: Actor = { id: "s-gateway", label: "gateway" };
const BOARD: Actor = { id: "s-board", label: "board" };

const DISPLAY = {
	repo: "my-pi-agent",
	root: "/Users/someone/repo/my-pi-agent",
	where: "~/.pi/agent/board/my-pi-agent",
} as const;

const WORKING_PLAN = "2026-12-23-1105-plan-rail-counts.md";

/** The board's cards: bytefly work in every lane, one card waiting on approval. */
async function seedSiteBoard(store: BoardStore, now: number): Promise<void> {
	await store.create(
		{
			title: "WeChat bridge replays missed parts",
			paths: ["packages/pi-bytefly-wechat/extensions/wechat"],
			note: "from a dropped connection",
			type: "feature",
		},
		LEAD,
		now - 600_000,
	);
	await store.create(
		{
			title: "Session mail lists unheld copies last",
			paths: ["packages/pi-bytefly-team/extensions/team/mail"],
			note: "waiting on the thread key",
			type: "bug",
		},
		LEAD,
		now - 540_000,
	);
	await store.create(
		{
			title: "Ui-pick renders two options",
			paths: ["packages/pi-bytefly/skills/ui-pick"],
			note: "from the design review",
			type: "feature",
		},
		LEAD,
		now - 510_000,
	);

	const planned = await store.create(
		{
			title: "Landing page follows both themes",
			paths: ["site/index.html", "site/assets/screens"],
			type: "feature",
			priority: "high",
		},
		LEAD,
		now - 420_000,
	);
	const plannedClaim = await store.mutate(planned.id, { kind: "claim" }, BOARD, now - 419_000);
	if (!plannedClaim.ok) throw new Error(plannedClaim.error);
	const plannedContract = await store.mutate(
		planned.id,
		{
			kind: "contract",
			artifact: { record: PLAN_PATH },
			goal: "One page shows four packs across four palettes",
			acceptance: "A theme switch swaps the page tokens and every screenshot",
			scopeOut: "No generated static site",
			verify: "bun run check",
		},
		BOARD,
		now - 418_000,
	);
	if (!plannedContract.ok) throw new Error(plannedContract.error);

	const doing = await store.create(
		{
			title: "Plan review rail counts blocks",
			paths: ["packages/pi-bytefly/extensions/plan/web"],
			note: "layout settled",
			priority: "high",
			type: "feature",
			breaking: true,
		},
		LEAD,
		now - 360_000,
	);
	await advance(store, doing.id, "execute", { owner: GATEWAY, planPath: WORKING_PLAN }, now - 359_000);
	const noted = await store.mutate(
		doing.id,
		{ kind: "note", text: "rail counts match blocks" },
		GATEWAY,
		now - 355_000,
	);
	if (!noted.ok) throw new Error(noted.error);

	const blocked = await store.create(
		{
			title: "Board desk keeps its thread across frames",
			paths: ["packages/pi-bytefly-team/extensions/team/view"],
			type: "bug",
			priority: "normal",
		},
		LEAD,
		now - 300_000,
	);
	await advance(store, blocked.id, "blocked", { owner: BOARD }, now - 299_000);

	const done = [
		{ title: "Theme vars named by role", paths: ["packages/pi-bytefly/themes"] },
		{ title: "Search converges on one fetch path", paths: ["packages/pi-bytefly/extensions/web-access"] },
		{ title: "Plan write stores the brief in the ledger", paths: ["packages/pi-bytefly/extensions/plan/doc"] },
		{ title: "Card dialog reads like its record", paths: ["packages/pi-bytefly-team/extensions/team/view"] },
		{ title: "Board triage folds duplicate cards", paths: ["packages/pi-bytefly-team/skills/board-triage"] },
	];
	for (const [index, spec] of done.entries()) {
		const at = now - (200 - index * 10) * 1000;
		const card = await store.create({ title: spec.title, paths: [...spec.paths], type: "refactor" }, LEAD, at);
		await advance(store, card.id, "done", { owner: GATEWAY }, at + 1000);
	}
}

const idOf = (actor: Actor): string => actor.id ?? actor.label;

/** The bus's mail: one ask waiting on the landing card, the two work threads, and one loose note. */
async function seedSiteBus(bus: string, now: number): Promise<void> {
	for (const actor of [LEAD, GATEWAY, BOARD]) {
		writeBusRecord(bus, { id: idOf(actor), label: actor.label, lastSeen: now });
	}
	await landMessage(
		bus,
		filedBy(LEAD, now, {
			id: "m-theme-ask",
			to: idOf(GATEWAY),
			toLabel: GATEWAY.label,
			kind: "ask",
			key: "theme",
			about: "#4",
			paths: ["site/index.html", "site/assets/screens", "packages/pi-bytefly/themes/bytefly-warm.json"],
			text: "should the warm shots reuse the same story as the cool ones?",
		}),
		now - 40_000,
	);
	await landMessage(
		bus,
		filedBy(BOARD, now, {
			id: "m-theme-event",
			to: idOf(GATEWAY),
			toLabel: GATEWAY.label,
			kind: "event",
			about: "#4",
			text: "all four palettes are wired, tokens and screenshots swap together",
		}),
		now - 25_000,
	);
	await landMessage(
		bus,
		filedBy(GATEWAY, now, {
			id: "m-theme-reply",
			to: idOf(LEAD),
			toLabel: LEAD.label,
			kind: "event",
			about: "#4",
			text: "cool, light, warm and warm-light are captured; page tokens switch with them",
		}),
		now - 18_000,
	);
	await landMessage(
		bus,
		filedBy(GATEWAY, now, {
			id: "m-rail-event",
			to: idOf(LEAD),
			toLabel: LEAD.label,
			kind: "event",
			about: "#5",
			text: "rail counts match the blocks; one test left for the outline order",
		}),
		now - 15_000,
	);
	await landMessage(
		bus,
		filedBy(BOARD, now, {
			id: "m-rail-peer",
			to: idOf(LEAD),
			toLabel: LEAD.label,
			kind: "event",
			about: "#5",
			text: "the review thread on the plan page reads clean now",
		}),
		now - 8_000,
	);
	await landMessage(
		bus,
		filedBy(LEAD, now, {
			id: "m-loose",
			to: idOf(GATEWAY),
			toLabel: GATEWAY.label,
			kind: "message",
			text: "the hero shots will use the real terminal capture",
		}),
		now - 90_000,
	);
}

async function captureTeamWorks(): Promise<void> {
	const session = await openTeamBoard({
		now: clock.now,
		seed: seedSiteBoard,
		display: DISPLAY,
		viewport: SHOT_VIEWPORT,
		dpr: SHOT_DPR,
	});
	const page = session.page.page;
	try {
		await expect(page.locator("#board-lanes .board-lane[data-lane]")).toHaveCount(5, { timeout: 10_000 });
		for (const palette of PALETTES) {
			await applyPalette(page, palette);
			await shoot(page, "team-works", palette);
		}
	} finally {
		await session.close();
	}
}

async function captureTeamMails(): Promise<void> {
	const bus = tempDir("site-shots-bus");
	await seedSiteBus(bus, clock.now());
	const session = await openTeamBoard({
		now: clock.now,
		seed: seedSiteBoard,
		bus,
		display: DISPLAY,
		viewport: SHOT_VIEWPORT,
		dpr: SHOT_DPR,
	});
	const page = session.page.page;
	try {
		const desk = new DeskPage(page);
		await desk.open();
		await desk.showThread("4");
		await expect(desk.read()).toContainText("should the warm shots reuse the same story", { timeout: 10_000 });
		for (const palette of PALETTES) {
			await applyPalette(page, palette);
			await shoot(page, "team-mails", palette);
		}
	} finally {
		await session.close();
	}
}

/** The palette stamp: the two theme files the landing's four palettes are stated by. */
const STAMP = join(OUT, "palette-stamp.json");

function themeVarsDigest(name: string): string {
	const raw = JSON.parse(readFileSync(join(REPO, "packages", "pi-bytefly", "themes", `${name}.json`), "utf8")) as {
		vars?: Record<string, string>;
	};
	return createHash("sha256")
		.update(JSON.stringify(raw.vars ?? {}))
		.digest("hex");
}

/** Record the theme-file digests the captured shots were made from. */
async function writePaletteStamp(): Promise<void> {
	const stamp = {
		"bytefly-cool": themeVarsDigest("bytefly-cool"),
		"bytefly-warm": themeVarsDigest("bytefly-warm"),
	};
	writeFileSync(STAMP, `${JSON.stringify(stamp, null, 2)}\n`);
}

/** The 1200x630 Open Graph card: the landing page's desktop first screen in warm-light. */
async function captureOgCard(): Promise<void> {
	const page = await harness().newPage({
		viewport: { width: 1440, height: 756 },
		deviceScaleFactor: 5 / 6,
		reducedMotion: "reduce",
	});
	try {
		await page.route(/^https?:\/\//, (route) => route.abort());
		await page.goto(pathToFileURL(join(REPO, "site", "index.html")).href, { waitUntil: "load" });
		const warmLight = PALETTES.find((palette) => palette.key === "warm-light");
		if (warmLight === undefined) throw new Error("warm-light palette missing");
		await applyPalette(page, warmLight);
		await page.locator(".hero__shot img").evaluate(async (node) => {
			const img = node as unknown as { complete: boolean; decode(): Promise<void> };
			if (!img.complete) await img.decode();
		});
		const png = await page.screenshot({ animations: "disabled", caret: "hide" });
		writeFileSync(join(REPO, "site", "assets", "og-card.png"), png);
	} finally {
		await page.close().catch(() => undefined);
	}
}

describe("the landing page's screenshots", () => {
	test("og card", captureOgCard);
	test("base-plan in four palettes", captureBasePlan);
	test("code-browse in four palettes", captureCodeBrowse);
	test("code-review in four palettes", captureCodeReview);
	test("team-works in four palettes", captureTeamWorks);
	test("team-mails in four palettes", captureTeamMails);
	test("palette stamp", writePaletteStamp);
});
