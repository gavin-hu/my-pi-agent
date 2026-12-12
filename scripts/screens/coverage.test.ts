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
import { SCREENS } from "./index.ts";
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

	test("pins every session frame at its own height, so it neither clips nor empties", () => {
		// A session fills the window it is handed, so its pin is a promise: the frame's content is
		// exactly that many rows. Drawn for one row the renderer pads nothing, so a session's own
		// length is what comes back — and that is the number the pin has to be, or the picture has
		// a clipped turn at its top or empty cells under its footer.
		const sessions = shotsOf().filter((shot) => shot.kind === "session");
		expect(sessions.length).toBeGreaterThan(0);
		for (const shot of sessions) {
			const screen = SCREENS[shot.name];
			expect(screen, `${shot.name} is a session shot with a frame`).toBeDefined();
			if (screen === undefined) continue;
			const rows = screen.size?.rows ?? 0;
			const natural = screen.render(screen.size?.width ?? 100, 1).length;
			// At least its content: a session pinned shorter than it draws scrolls, and the capture
			// then keeps the tail of the frame and drops the header. And no more than the front
			// door's three spare rows, which its own case below accounts for by name — a frame with
			// a dozen spare rows in its middle is a poster with a hole where a rail would be.
			const spare = shot.name === "chrome" ? 3 : 0;
			expect(rows, `${shot.name} draws ${natural} rows and is pinned at ${rows}`).toBe(natural + spare);
		}
	});

	test("proves every capability somewhere, and proves nothing that is not one", () => {
		const proved = new Set(STORIES.flatMap((story) => story.shots.flatMap((shot) => shot.proves)));
		const claims = new Set(STORIES.flatMap((story) => story.extensions));
		expect([...proved].sort()).toEqual([...claims].sort());
		for (const capability of proved) expect(pageStems()).toContain(capability);
	});
});
