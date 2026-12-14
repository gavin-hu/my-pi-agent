/**
 * The story spine, held to the tree (dev tooling).
 *
 * `stories.ts` is authored, so the suite is what keeps it honest: every page the site
 * publishes is claimed by a story, every capability a story names is one the tree can
 * locate a package for, and no two stories claim the same shot — a picture with two owners
 * is a picture whose caption nobody owns.
 *
 * The tree is read here rather than in the module, so the cases fail with the page or the
 * capability in the message instead of a stack.
 */

import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { capabilitiesOf, extensionOwners, shotsOf, STORIES, storiesByPackage } from "./stories.ts";
import { HERO, HERO_WINDOW, SCREENS, SESSION_WINDOW } from "./index.ts";
import { repo } from "../theme.ts";

/** Every page under `docs/extensions/`, as a capability stem: the four packs' twenty. */
function pageStems(): string[] {
	return readdirSync(join(repo, "docs", "extensions"))
		.filter((name) => name.endsWith(".md") && name !== "README.md")
		.map((name) => name.slice(0, -3))
		.sort();
}

const OWNERS = extensionOwners(repo);

describe("the spine", () => {
	test("claims every page the site publishes, and nothing that is not a page", () => {
		// The pages are the capability set; a story naming something else would be a
		// capability no reader can open, and a page no story names is a page with no errand.
		expect([...capabilitiesOf()].sort()).toEqual(pageStems());
	});

	test("names a package for every capability, the page-only ones included", () => {
		// `card` has no extension directory of its own: it is a tool area inside the team
		// extension, and the walk has to find it there or the report cannot file its row.
		const missing = capabilitiesOf().filter((capability) => !OWNERS.byCapability.has(capability));
		expect(missing).toEqual([]);
		expect(OWNERS.byCapability.get("card")).toBe("@gavin-hu/pi-bytefly-team");
		expect(OWNERS.byCapability.get("bytefly")).toBe("@gavin-hu/pi-bytefly");
		expect(OWNERS.byCapability.get("codebase")).toBe("@gavin-hu/pi-bytefly-code");
		expect(OWNERS.byCapability.get("wechat")).toBe("@gavin-hu/pi-bytefly-wechat");
	});

	test("gives every shot one story and every story one package", () => {
		const names = shotsOf().map((shot) => shot.name);
		expect(new Set(names).size, `two stories claim one shot: ${names.join(", ")}`).toBe(names.length);

		// The four packages are all represented, and each group reads in the order authored.
		const groups = storiesByPackage(OWNERS);
		expect(groups.map((group) => group.pkg)).toEqual([
			"@gavin-hu/pi-bytefly",
			"@gavin-hu/pi-bytefly-team",
			"@gavin-hu/pi-bytefly-code",
			"@gavin-hu/pi-bytefly-wechat",
		]);
		expect(groups.flatMap((group) => group.stories)).toEqual([...STORIES]);
	});

	test("shoots every session frame in one window, tall enough for the tallest", () => {
		// A reader compares pictures, so two frames in two window sizes read as two terminals. One
		// window serves the set; the tallest content — the context report — sets it, and every other
		// frame fills the difference with spare rows where a live window leaves them. The hero is the
		// set's one exception and its own size: it is the entry README's picture, met alone, and four
		// packs' blocks do not fit the set's rows.
		const sessions = shotsOf().filter((shot) => shot.kind === "session");
		expect(sessions.length).toBeGreaterThan(0);
		expect(sessions.filter((shot) => shot.name === HERO).length, `${HERO} is the hero and no story shoots it`).toBe(1);
		for (const shot of sessions) {
			const screen = SCREENS[shot.name];
			expect(screen, `${shot.name} is a session shot with a frame`).toBeDefined();
			if (screen === undefined) continue;
			const window = shot.name === HERO ? HERO_WINDOW : SESSION_WINDOW;
			expect(screen.size, `${shot.name} uses ${window.width}×${window.rows}`).toEqual({ ...window });
			// Drawn for one row the renderer pads nothing, so a session's own length comes back: it
			// must fit the window, or the capture keeps the frame's tail and drops its header.
			const natural = screen.render(screen.size.width, 1).length;
			expect(natural, `${shot.name} draws ${natural} rows into ${screen.size.rows}`).toBeLessThanOrEqual(
				screen.size.rows,
			);
			// And it fills the window: a frame whose transcript stops halfway leaves a gap a reader
			// reads as a mistake, so every one of these earns its rows. The band is eight, not the five the
			// content width wanted, because the window is wider than the content: prose and blocks wrap
			// less at 163 columns, so the shortest frame sits further below the tallest than it did — the
			// gap is the spare rows a live window leaves between the turn rule and the rails.
			expect(natural, `${shot.name} fills only ${natural} of ${screen.size.rows} rows`).toBeGreaterThan(
				screen.size.rows - 8,
			);
		}
	});

	test("proves every capability somewhere, and proves nothing that is not one", () => {
		const proved = new Set(STORIES.flatMap((story) => story.shots.flatMap((shot) => shot.proves)));
		const claims = new Set(STORIES.flatMap((story) => story.extensions));
		expect([...proved].sort()).toEqual([...claims].sort());
		for (const capability of proved) expect(pageStems()).toContain(capability);
	});
});
