/**
 * What the focused row says `Space` writes, and the page it says the pack ships.
 *
 * The entries are pinned to the strings `picker/toggle.ts` builds rather than to a
 * second description of them: a pane that says `+extensions/hello.ts` while the
 * toggle writes something else is the bug this module exists to prevent.
 */

import { describe, expect, test } from "bun:test";
import { nextTopLevelList } from "../picker/toggle.ts";
import { getPackageResourcePattern } from "../picker/resources.ts";
import { makeItem, packageExtension, skillItem } from "../../../test/helpers/fixtures/picker.ts";
import { docPage, PI_SETTINGS_FILE, resourceWrite, settingsFile } from "./tui/writes.ts";

const global = { scope: "global" as const, cwd: "/work", agentDir: "/agent" };
const project = { scope: "project" as const, cwd: "/work", agentDir: "/agent", settingsRoot: "/checkout" };

describe("the write a toggle makes", () => {
	test("names the personal file and the entry a Global toggle adds", () => {
		const item = makeItem();
		const write = resourceWrite(item, "extensions", true, global);
		// The same string the toggle writes into the kind's list, not a paraphrase of it.
		const written = nextTopLevelList([], "extensions/hello.ts", true);

		expect(write.file).toBe(`/agent/${PI_SETTINGS_FILE}`);
		expect(write.entry).toBe(`extensions ${written.at(-1)}`);
		expect(write.entry).toBe("extensions +extensions/hello.ts");
	});

	test("says `-` for the row a toggle would switch off", () => {
		expect(resourceWrite(makeItem({ enabled: false }), "extensions", false, global).entry).toBe(
			"extensions -extensions/hello.ts",
		);
	});

	test("names the project file and the override pattern", () => {
		// An inherited resource is addressed by its own path in a Project override.
		const write = resourceWrite(skillItem("hello"), "skills", true, project);

		expect(write.file).toBe(`.pi/${PI_SETTINGS_FILE}`);
		expect(write.entry).toBe("skills +/agent/skills/hello/SKILL.md");
	});

	test("puts a package row's filter inside its entry, named by source and kind", () => {
		const item = packageExtension("plan", true);
		const write = resourceWrite(item, "extensions", true, global);

		expect(write.entry).toBe(`packages[npm:pkg] extensions +${getPackageResourcePattern(item)}`);
		expect(write.entry).toBe("packages[npm:pkg] extensions +plan/index.ts");
	});

	test("shortens a file under the home directory the way the confirm notice does", () => {
		const home = { ...global, agentDir: `${process.env.HOME ?? ""}/.pi/agent` };
		if ((process.env.HOME ?? "") === "") return;
		expect(settingsFile("global", home)).toBe(`${process.env.HOME}/.pi/agent/${PI_SETTINGS_FILE}`);
		expect(resourceWrite(makeItem(), "extensions", true, home).file).toBe(`~/.pi/agent/${PI_SETTINGS_FILE}`);
	});
});

describe("the page an extension ships", () => {
	test("names the page when the pack ships one, and nothing when it does not", () => {
		expect(docPage("bytefly", (name) => name === "bytefly")).toBe("docs/extensions/bytefly.md");
		expect(docPage("elsewhere", () => false)).toBeUndefined();
	});
});
