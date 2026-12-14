/**
 * The errands the pack answers, and the frames that prove them (dev tooling).
 *
 * A docs page is a capability. This table says what a person is *doing* when they open that
 * page, and which pictures honestly show it — the one fact nothing else in the tree states.
 *
 * Two rules, both learned by applying them:
 *
 * - **a shot proves a list of capabilities**, so one window proves as many as it can honestly
 *   show. The nine pages that had no picture are proved by three windows;
 * - **a capability's picture is a window, not a component.** A frame is the session a person
 *   meets it in — the turn that drew the block, the dialog over the composer, the report where
 *   the editor was — so there is no poster of one component in a window of its own. What cannot
 *   be a window is a browser drawing, and those are `page` shots.
 *
 * The package is never typed here. `packages/<pack>/extensions/<x>/` owns capability `x`, and a
 * capability with no directory of its own — the board's `card` tool, which lives inside the team
 * extension — is found as `packages/<pack>/extensions/<ext>/<x>/` when `docs/extensions/<x>.md`
 * exists. `extensionOwners` reads both, and `coverage.ts` compares what it finds against the
 * capabilities these stories claim.
 *
 * What is *not* here: a frame's size (the registry's, `index.ts`), its fingerprint (the record's,
 * `frames.ts`), and its asset path (`assets/screens/<name>.png` for a frame this tooling draws,
 * `assets/tools/<name>.png` for a tool block `capture:tool-pngs` wrote, and the same stem either
 * way for a page `capture:board` and its siblings wrote). A lighter copy such as `chrome.webp`
 * is a derivative of its shot, not a shot.
 */

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** What a picture is: a window this tooling draws, or one another command already shot. */
export type ShotKind =
	/** A whole session window: header, one turn, the rails, the footer or a panel. */
	| "session"
	/** A browser drawing: the board, a plan review, a codebase view. */
	| "page"
	/** A tool block under `assets/tools/`, shot by `capture:tool-pngs`. */
	| "tool";

/** One picture: its asset stem, what it is, and the capabilities its frame honestly shows. */
export interface Shot {
	/** The asset stem: `assets/screens/<name>.png`, or `assets/tools/<name>.png` for a tool. */
	name: string;
	kind: ShotKind;
	/** The capabilities this frame shows, each a `docs/extensions/` page stem. */
	proves: readonly string[];
}

/** One errand: what a person is doing, what answers it, and the pictures that prove it. */
export interface Story {
	id: string;
	/** The errand in the person's own words — never a feature name. */
	want: string;
	/** The capabilities (`docs/extensions/` page stems) this errand needs. */
	extensions: readonly string[];
	shots: readonly Shot[];
}

/**
 * The stories in reading order: the base pack's day first, then the two packs a session
 * reaches for, then the phone. A story's package is the one that owns its first extension,
 * so this order is also the order the report prints.
 */
export const STORIES: readonly Story[] = [
	{
		id: "the-whole-pack",
		want: "One session shows me the card I took, the diff a reviewer commented on, and the answer my phone got",
		extensions: ["bytefly", "goal", "todo", "card", "team", "serve", "codebase", "wechat"],
		shots: [
			{
				name: "pack",
				kind: "session",
				proves: ["bytefly", "goal", "todo", "card", "team", "codebase", "serve", "wechat"],
			},
		],
	},
	{
		id: "open-the-session",
		want: "I open a session and it already shows me what I am working on",
		extensions: ["bytefly", "goal", "todo"],
		shots: [{ name: "chrome", kind: "session", proves: ["bytefly", "goal", "todo"] }],
	},
	{
		id: "it-asks-instead-of-guessing",
		want: "It asks me instead of guessing at what I meant",
		extensions: ["question"],
		shots: [{ name: "question", kind: "session", proves: ["question"] }],
	},
	{
		id: "decide-before-writing",
		want: "I decide before the model writes anything",
		extensions: ["plan"],
		shots: [{ name: "plan-review", kind: "page", proves: ["plan"] }],
	},
	{
		id: "see-where-the-window-goes",
		want: "I see what is eating my context before it runs out",
		extensions: ["context"],
		shots: [{ name: "context", kind: "session", proves: ["context"] }],
	},
	{
		id: "hand-part-of-it-off",
		want: "I hand part of it off, keep the thread, and I am told when it lands",
		extensions: ["subagent", "pending", "job"],
		shots: [{ name: "hand-off", kind: "session", proves: ["subagent", "pending", "job"] }],
	},
	{
		id: "what-outlives-the-turn",
		want: "What I decided, and the tree I decided it in, both survive the session",
		extensions: ["memory", "git"],
		shots: [{ name: "outlives", kind: "session", proves: ["git", "memory"] }],
	},
	{
		id: "what-it-may-touch",
		want: "I see exactly what the model can reach, and where it stops",
		extensions: ["capability", "file-read", "file-open", "web-access"],
		shots: [{ name: "reach", kind: "session", proves: ["capability", "file-read", "file-open", "web-access"] }],
	},
	{
		id: "see-what-needs-me",
		want: "I open the round and see what needs me, and what it says to its peers",
		extensions: ["team", "serve"],
		shots: [
			{ name: "board", kind: "page", proves: ["team", "serve"] },
			{ name: "team", kind: "page", proves: ["team"] },
			{ name: "mail", kind: "page", proves: ["team"] },
		],
	},
	{
		id: "finish-one-card",
		want: "I take one card, finish it, and sign it before it lands",
		extensions: ["card"],
		shots: [
			{ name: "card", kind: "session", proves: ["card"] },
			{ name: "card-dialog", kind: "page", proves: ["card"] },
		],
	},
	{
		id: "read-the-change",
		want: "I read the change in a browser and comment on the line",
		extensions: ["codebase"],
		shots: [
			{ name: "codebase-browse", kind: "page", proves: ["codebase"] },
			{ name: "codebase-review", kind: "page", proves: ["codebase"] },
			{ name: "codebase-file", kind: "page", proves: ["codebase"] },
		],
	},
	{
		id: "my-phone-asks",
		want: "My phone can ask the same session",
		extensions: ["wechat"],
		shots: [{ name: "wechat", kind: "session", proves: ["wechat"] }],
	},
];

/** Every capability the stories claim, in the order the stories name them. */
export function capabilitiesOf(stories: readonly Story[] = STORIES): string[] {
	const seen = new Set<string>();
	for (const story of stories) {
		for (const capability of [...story.extensions, ...story.shots.flatMap((shot) => shot.proves)]) {
			seen.add(capability);
		}
	}
	return [...seen];
}

/** Every shot the stories name, in reading order, and the story that owns it. */
export function shotsOf(stories: readonly Story[] = STORIES): Array<Shot & { story: string }> {
	return stories.flatMap((story) => story.shots.map((shot) => ({ ...shot, story: story.id })));
}

/** The capabilities `name` may name: an extension directory, and a page stem as well. */
function pageStems(siteDir: string): Set<string> {
	const dir = join(siteDir, "extensions");
	if (!existsSync(dir)) return new Set();
	return new Set(
		readdirSync(dir)
			.filter((name) => name.endsWith(".md") && name !== "README.md")
			.map((name) => name.slice(0, -3)),
	);
}

/** Where a capability's code lives: one package per capability, read from the tree. */
export interface Owners {
	/** Capability to the package that owns it, for every capability the tree can answer. */
	byCapability: Map<string, string>;
	/** The directory each capability was found at, for a report that has to say where. */
	at: Map<string, string>;
}

/**
 * Read which package owns each capability.
 *
 * The extension walk is the fact: `packages/<pack>/extensions/<x>/` is capability `x`. A
 * capability with no directory of its own is a tool area inside an extension — the board's
 * `card` sits at `packages/pi-bytefly-team/extensions/team/card/` — and it counts only when
 * `docs/extensions/<x>.md` exists, because an extension's own subdirectories (`mail`, `seat`,
 * `view`) are parts of that extension rather than capabilities.
 */
export function extensionOwners(root: string, siteDir = join(root, "docs")): Owners {
	const packages = join(root, "packages");
	const pages = pageStems(siteDir);
	const owners: Owners = { byCapability: new Map(), at: new Map() };
	if (!existsSync(packages)) return owners;

	for (const dir of readdirSync(packages).sort()) {
		const manifest = join(packages, dir, "package.json");
		if (!existsSync(manifest)) continue;
		const pkg = `@gavin-hu/${dir}`;
		const extensions = join(packages, dir, "extensions");
		if (!existsSync(extensions)) continue;
		for (const extension of readdirSync(extensions).sort()) {
			const path = join(extensions, extension);
			owners.byCapability.set(extension, pkg);
			owners.at.set(extension, path);
			for (const inside of readdirSync(path).sort()) {
				if (!pages.has(inside) || owners.byCapability.has(inside)) continue;
				owners.byCapability.set(inside, pkg);
				owners.at.set(inside, join(path, inside));
			}
		}
	}
	return owners;
}

/** The package a capability belongs to, or `undefined` where the tree answers nothing. */
export function packageOf(capability: string, owners: Owners): string | undefined {
	return owners.byCapability.get(capability);
}

/** The stories grouped by the package that owns their first extension, in reading order. */
export function storiesByPackage(
	owners: Owners,
	stories: readonly Story[] = STORIES,
): Array<{
	pkg: string;
	stories: Story[];
}> {
	const groups: Array<{ pkg: string; stories: Story[] }> = [];
	for (const story of stories) {
		const first = story.extensions[0];
		const pkg = (first !== undefined ? packageOf(first, owners) : undefined) ?? "unknown";
		const group = groups.find((candidate) => candidate.pkg === pkg);
		if (group) group.stories.push(story);
		else groups.push({ pkg, stories: [story] });
	}
	return groups;
}
