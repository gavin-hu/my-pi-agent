/**
 * The picker runtime's scope: the two views, which document a toggle edits, the
 * dirty flag, and the item the screen then shows.
 *
 * `override.test.ts` holds the project layer — clearing an override and what a
 * failed write leaves behind — and `picker.test.ts` what the runtime is handed.
 */

import { describe, expect, test } from "bun:test";
import { createPickerRuntime, type PickerRuntime, type RuntimeDeps } from "./runtime.ts";
import {
	makeDiscovery,
	makeItem,
	makeStore,
	packageExtension,
	packageSkill,
	skillItem,
} from "../../../../../test/helpers/fixtures/picker.ts";

/** A top-level personal extension: what `makeItem` is with no overrides. */
const personal = (path: string) => makeItem({ path });

/**
 * The runtime opened on Global scope, where the personal document is written.
 * Project is the default, so a test about the global write path says so.
 */
function openedGlobally(deps: RuntimeDeps): PickerRuntime {
	const runtime = createPickerRuntime(deps);
	runtime.setScope("global");
	return runtime;
}

describe("the pending list", () => {
	test("records a write with its file and the value each way, in the layer it landed in", async () => {
		const store = makeStore({ global: { extensions: [] } });
		const { discovery } = makeDiscovery({ extensions: [personal("/agent/extensions/a.ts")], globalStore: store });
		const runtime = openedGlobally({ discovery, cwd: "/proj", agentDir: "/agent" });

		await runtime.toggle("extensions", runtime.items("extensions")[0]);

		expect(runtime.pending()).toEqual([
			{
				key: expect.any(String),
				section: "extensions",
				label: expect.any(String),
				scope: "global",
				file: "/agent/settings.json",
				from: "on",
				to: "off",
			},
		]);
	});

	test("cancels when the same row is toggled back, so Space twice is the undo", async () => {
		const store = makeStore({ global: { extensions: [] } });
		const { discovery } = makeDiscovery({ extensions: [personal("/agent/extensions/a.ts")], globalStore: store });
		const runtime = openedGlobally({ discovery, cwd: "/proj", agentDir: "/agent" });

		const row = runtime.items("extensions")[0];
		await runtime.toggle("extensions", row);
		await runtime.toggle("extensions", row);

		expect(runtime.pending()).toEqual([]);
		expect(runtime.isDirty()).toBe(false);
	});

	test("forgets every write once the reload has applied them", async () => {
		const store = makeStore({ global: { extensions: [] } });
		const { discovery } = makeDiscovery({ extensions: [personal("/agent/extensions/a.ts")], globalStore: store });
		const runtime = openedGlobally({ discovery, cwd: "/proj", agentDir: "/agent" });

		await runtime.toggle("extensions", runtime.items("extensions")[0]);
		expect(runtime.isDirty()).toBe(true);

		runtime.markApplied();

		expect(runtime.pending()).toEqual([]);
		expect(runtime.isDirty()).toBe(false);
	});
});

describe("runtime toggling", () => {
	test("writes a top-level global disable pattern and flips the item", async () => {
		const store = makeStore({ global: { extensions: [] } });
		const { discovery } = makeDiscovery({ extensions: [personal("/agent/extensions/a.ts")], globalStore: store });
		const runtime = openedGlobally({ discovery, cwd: "/proj", agentDir: "/agent" });

		const row = runtime.items("extensions")[0];
		await runtime.toggle("extensions", row);

		expect(store.calls.setExtensionPaths.at(-1)).toEqual(["-extensions/a.ts"]);
		expect(row.enabled).toBe(false);
		expect(runtime.isDirty()).toBe(true);
		expect(runtime.disabledCount("extensions")).toBe(1);
		expect(store.flushCount()).toBe(1);
	});

	test("writes a top-level skill pattern into the skills array", async () => {
		const store = makeStore({ global: { skills: [] } });
		const { discovery } = makeDiscovery({ skills: [skillItem("pdf")], globalStore: store });
		const runtime = openedGlobally({ discovery, cwd: "/proj", agentDir: "/agent" });

		const row = runtime.items("skills")[0];
		await runtime.toggle("skills", row);

		expect(store.calls.setSkillPaths.at(-1)).toEqual(["-skills/pdf/SKILL.md"]);
		expect(store.calls.setExtensionPaths).toEqual([]);
		expect(row.enabled).toBe(false);
		expect(runtime.disabledCount("skills")).toBe(1);
	});

	test("writes a package filter through setPackages", async () => {
		const store = makeStore({ packages: ["npm:pkg"] });
		const { discovery } = makeDiscovery({ extensions: [packageExtension("b", true)], globalStore: store });
		const runtime = openedGlobally({ discovery, cwd: "/proj", agentDir: "/agent" });

		await runtime.toggle("extensions", runtime.items("extensions")[0]);

		expect(store.calls.setPackages.at(-1)).toEqual([{ source: "npm:pkg", extensions: ["-b/index.ts"] }]);
	});

	test("writes a package skill into the entry's skills filter", async () => {
		const store = makeStore({ packages: ["npm:pkg"] });
		const { discovery } = makeDiscovery({ skills: [packageSkill("pdf")], globalStore: store });
		const runtime = openedGlobally({ discovery, cwd: "/proj", agentDir: "/agent" });

		await runtime.toggle("skills", runtime.items("skills")[0]);

		expect(store.calls.setPackages.at(-1)).toEqual([{ source: "npm:pkg", skills: ["-skills/pdf/SKILL.md"] }]);
	});

	test("surfaces a rejected write instead of flipping the item", async () => {
		const store = makeStore({ global: { extensions: [] } });
		store.failFlush(new Error("disk full"));
		const errors: string[] = [];
		const { discovery } = makeDiscovery({ extensions: [personal("/agent/extensions/a.ts")], globalStore: store });
		const runtime = createPickerRuntime({
			discovery,
			cwd: "/proj",
			agentDir: "/agent",
			onError: (message) => errors.push(message),
		});
		runtime.setScope("global");

		const row = runtime.items("extensions")[0];
		await runtime.toggle("extensions", row);

		expect(errors).toEqual(["disk full"]);
		expect(row.enabled).toBe(true);
		expect(runtime.isDirty()).toBe(false);
	});

	test("reports the error Pi records for a failed write, naming its file", async () => {
		const store = makeStore({ global: { extensions: [] } });
		// Pi's flush resolves and queues the failure for `drainErrors`; the row is
		// only flipped when no error comes back.
		store.recordError(new Error("EACCES: permission denied"), "/agent/settings.json");
		const errors: string[] = [];
		const { discovery } = makeDiscovery({ extensions: [personal("/agent/extensions/a.ts")], globalStore: store });
		const runtime = createPickerRuntime({
			discovery,
			cwd: "/proj",
			agentDir: "/agent",
			onError: (message) => errors.push(message),
		});
		runtime.setScope("global");

		const row = runtime.items("extensions")[0];
		await runtime.toggle("extensions", row);

		expect(errors).toEqual(["/agent/settings.json: EACCES: permission denied"]);
		expect(row.enabled).toBe(true);
		expect(runtime.isDirty()).toBe(false);
	});

	test("refuses a toggle while the settings file cannot be read", async () => {
		const store = makeStore({ global: { extensions: [] }, loadErrors: ["Unexpected token '}'"] });
		const errors: string[] = [];
		const { discovery } = makeDiscovery({ extensions: [personal("/agent/extensions/a.ts")], globalStore: store });
		const runtime = createPickerRuntime({
			discovery,
			cwd: "/proj",
			agentDir: "/agent",
			onError: (message) => errors.push(message),
		});
		runtime.setScope("global");

		const row = runtime.items("extensions")[0];
		await runtime.toggle("extensions", row);

		expect(errors).toEqual(["Unexpected token '}'"]);
		expect(store.calls.setExtensionPaths).toEqual([]);
		expect(row.enabled).toBe(true);
		expect(runtime.isDirty()).toBe(false);
	});
});

describe("runtime scope", () => {
	test("opens on Project when the project is trusted, and on Global when it is not", () => {
		const trusted = makeDiscovery({ extensions: [personal("/agent/extensions/a.ts")], trusted: true });
		expect(createPickerRuntime({ ...trusted, cwd: "/proj", agentDir: "/agent" }).scope()).toBe("project");

		const untrusted = makeDiscovery({ extensions: [personal("/agent/extensions/a.ts")], trusted: false });
		expect(createPickerRuntime({ ...untrusted, cwd: "/proj", agentDir: "/agent" }).scope()).toBe("global");
	});

	test("switches between global and project views when trusted", () => {
		const { discovery } = makeDiscovery({
			extensions: [personal("/agent/extensions/a.ts")],
			effectiveExtensions: [personal("/proj/extensions/p.ts")],
			trusted: true,
		});
		const runtime = createPickerRuntime({ discovery, cwd: "/proj", agentDir: "/agent" });

		expect(runtime.items("extensions")[0].path).toBe("/proj/extensions/p.ts");
		runtime.setScope("global");
		expect(runtime.items("extensions")[0].path).toBe("/agent/extensions/a.ts");
	});

	test("switches both kinds together, so one scope drives the screen", () => {
		const { discovery } = makeDiscovery({
			skills: [skillItem("global-skill")],
			effectiveSkills: [skillItem("project-skill")],
			trusted: true,
		});
		const runtime = createPickerRuntime({ discovery, cwd: "/proj", agentDir: "/agent" });

		expect(runtime.items("skills")[0].path).toContain("project-skill");
		runtime.setScope("global");
		expect(runtime.items("skills")[0].path).toContain("global-skill");
	});

	test("refuses the project scope when the project is untrusted", () => {
		const { discovery } = makeDiscovery({ extensions: [personal("/agent/extensions/a.ts")], trusted: false });
		const runtime = createPickerRuntime({ discovery, cwd: "/proj", agentDir: "/agent" });

		runtime.setScope("project");

		expect(runtime.scope()).toBe("global");
		expect(runtime.projectAvailable()).toBe(false);
	});

	test("honours the scope the last invocation left, in a trusted project", () => {
		const { discovery } = makeDiscovery({ extensions: [personal("/agent/extensions/a.ts")], trusted: true });

		expect(createPickerRuntime({ discovery, cwd: "/proj", agentDir: "/agent", remembered: "global" }).scope()).toBe(
			"global",
		);
		expect(createPickerRuntime({ discovery, cwd: "/proj", agentDir: "/agent" }).scope()).toBe("project");
	});

	test("never honours a remembered project in an untrusted one, whatever the record says", () => {
		const { discovery } = makeDiscovery({ extensions: [personal("/agent/extensions/a.ts")], trusted: false });
		const runtime = createPickerRuntime({
			discovery,
			cwd: "/proj",
			agentDir: "/agent",
			remembered: "project",
		});

		expect(runtime.scope()).toBe("global");
		runtime.setScope("project");
		expect(runtime.scope()).toBe("global");
	});

	test("remembers each flip, and nothing else", () => {
		const { discovery } = makeDiscovery({ extensions: [personal("/agent/extensions/a.ts")], trusted: true });
		const remembered: string[] = [];
		const runtime = createPickerRuntime({
			discovery,
			cwd: "/proj",
			agentDir: "/agent",
			remember: (scope) => remembered.push(scope),
		});

		runtime.setScope("global");
		// Choosing the scope it is already in is not a flip, so it writes no record.
		runtime.setScope("global");
		runtime.setScope("project");

		expect(remembered).toEqual(["global", "project"]);
	});
});
