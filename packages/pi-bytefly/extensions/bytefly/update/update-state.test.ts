/**
 * The small pieces the surface keeps: the painted state, the release register, and the version
 * arithmetic a comparison runs on.
 */

import { describe, expect, test } from "bun:test";
import { noticeOf } from "../../../../../test/helpers/fixtures/update.ts";
import { fakeCtx } from "../../../../../test/helpers/context.ts";
import { makeFakePi } from "../../../../../test/helpers/fakes.ts";
import { registerPiRelease } from "./release.ts";
import { createUpdateState, paintLatest, type UpdateSource } from "./state.ts";
import type { PiRelease, ReleaseNoticePrototype } from "./types.ts";
import { isNewerVersion, parseVersion } from "./version.ts";

describe("paintLatest", () => {
	test("records a version and repaints once", () => {
		const store = createUpdateState();
		let paints = 0;
		paintLatest(store, "0.12.0", () => paints++);

		expect(store.latest()).toBe("0.12.0");
		expect(paints).toBe(1);
	});

	test("does not repaint a value the store already holds", () => {
		const store = createUpdateState();
		store.set("0.12.0");
		let paints = 0;
		paintLatest(store, "0.12.0", () => paints++);

		expect(paints).toBe(0);
	});

	test("clears the marker and repaints for a session that lost its version", () => {
		const store = createUpdateState();
		store.set("0.12.0");
		let paints = 0;
		paintLatest(store, undefined, () => paints++);

		expect(store.latest()).toBeUndefined();
		expect(paints).toBe(1);
	});

	test("works without a surface to repaint", () => {
		const store = createUpdateState();
		expect(() => paintLatest(store, "0.12.0")).not.toThrow();
		expect(store.latest()).toBe("0.12.0");
	});
});

describe("registerPiRelease", () => {
	/** Boot Pi's release surface over a fake prototype Pi would have drawn on. */
	function bootUpdate(options: { mode?: string; currentVersion?: string } = {}) {
		const { pi, customMessages } = makeFakePi({ settings: {} });
		const { ctx } = fakeCtx({ mode: options.mode ?? "tui" });
		const drawn: PiRelease[] = [];
		const prototype: ReleaseNoticePrototype = {
			showNewVersionNotification: (release) => drawn.push(release),
		};
		const latest = createUpdateState();
		let repaints = 0;
		registerPiRelease(pi, latest, {
			prototype,
			currentVersion: options.currentVersion ?? "1.3.0",
			onUpdate: () => repaints++,
		});
		const start = async (): Promise<void> => {
			for (const handler of pi.handlers.get("session_start") ?? []) await handler({}, ctx);
		};
		const shutdown = async (): Promise<void> => {
			for (const handler of pi.handlers.get("session_shutdown") ?? []) await handler({}, ctx);
		};
		return { pi, customMessages, prototype, drawn, latest, start, shutdown, repaints: () => repaints };
	}

	test("records Pi's new version and posts one notice", async () => {
		const booted = bootUpdate();
		await booted.start();

		booted.prototype.showNewVersionNotification({ version: "1.4.0" });

		expect(booted.latest.latest()).toBe("1.4.0");
		expect(booted.repaints()).toBe(1);
		expect(booted.drawn).toEqual([]);
		const message = noticeOf(booted.customMessages);
		expect(message.details.title).toBe("pi v1.4.0 is available");
		expect(message.content).toContain("v1.3.0");
	});

	test("announces once per load, but keeps recording the version", async () => {
		const booted = bootUpdate();
		await booted.start();

		booted.prototype.showNewVersionNotification({ version: "1.4.0" });
		booted.prototype.showNewVersionNotification({ version: "1.5.0" });

		expect(booted.customMessages).toHaveLength(1);
		expect(booted.latest.latest()).toBe("1.5.0");
	});

	test("restores Pi's method and clears the marker on shutdown", async () => {
		const booted = bootUpdate();
		await booted.start();
		booted.prototype.showNewVersionNotification({ version: "1.4.0" });

		await booted.shutdown();
		booted.prototype.showNewVersionNotification({ version: "1.5.0" });

		expect(booted.latest.latest()).toBeUndefined();
		expect(booted.customMessages).toHaveLength(1);
		expect(booted.drawn).toEqual([{ version: "1.5.0" }]);
	});

	test("leaves Pi's method alone outside the interactive mode", async () => {
		const booted = bootUpdate({ mode: "print" });
		const original = booted.prototype.showNewVersionNotification;
		await booted.start();

		expect(booted.prototype.showNewVersionNotification).toBe(original);
	});
});

describe("createUpdateState", () => {
	test("starts with nothing known and records what it is given", () => {
		const state: UpdateSource = createUpdateState();
		expect(state.latest()).toBeUndefined();
		state.set("0.12.0");
		expect(state.latest()).toBe("0.12.0");
	});

	test("clears on an empty set", () => {
		const state = createUpdateState();
		state.set("0.12.0");
		state.set("");
		expect(state.latest()).toBeUndefined();
	});

	test("keeps each store separate, so a reload cannot inherit the last session's value", () => {
		const first = createUpdateState();
		first.set("0.12.0");
		expect(createUpdateState().latest()).toBeUndefined();
	});
});

describe("parseVersion and isNewerVersion", () => {
	test("reads a plain and a partial core, filling the missing segments with 0", () => {
		expect(parseVersion("1.2.3")).toEqual({ core: [1, 2, 3], pre: [] });
		expect(parseVersion("1.2")).toEqual({ core: [1, 2, 0], pre: [] });
		expect(parseVersion("1")).toEqual({ core: [1, 0, 0], pre: [] });
	});

	test("tolerates a leading v and surrounding whitespace", () => {
		expect(parseVersion(" v0.11.4 ")).toEqual({ core: [0, 11, 4], pre: [] });
	});

	test("keeps the prerelease and drops build metadata", () => {
		expect(parseVersion("0.12.0-beta.1+build.5")).toEqual({ core: [0, 12, 0], pre: ["beta", "1"] });
	});

	test("rejects anything that is not a version", () => {
		for (const value of ["", "latest", "*", "1.2.x", "1..2", "1.2.3-", "1.2.3-..", "v", "1.2.3.4", "-1.2.3"]) {
			expect(parseVersion(value), value).toBeUndefined();
		}
	});

	test("orders the core numerically, not lexically", () => {
		expect(isNewerVersion("0.12.0", "0.11.4")).toBe(true);
		expect(isNewerVersion("0.11.10", "0.11.9")).toBe(true);
		expect(isNewerVersion("1.0.0", "0.99.99")).toBe(true);
		expect(isNewerVersion("0.11.4", "0.12.0")).toBe(false);
		expect(isNewerVersion("0.10.0", "0.11.4")).toBe(false);
	});

	test("treats the same version as no upgrade, regardless of notation", () => {
		expect(isNewerVersion("0.11.4", "0.11.4")).toBe(false);
		expect(isNewerVersion("v0.11.4", "0.11.4")).toBe(false);
		expect(isNewerVersion("0.11.4+build.2", "0.11.4")).toBe(false);
	});

	test("ranks a prerelease below its release and above the previous one", () => {
		expect(isNewerVersion("0.12.0", "0.12.0-beta.2")).toBe(true);
		expect(isNewerVersion("0.12.0-beta.2", "0.12.0")).toBe(false);
		expect(isNewerVersion("0.12.0-beta.2", "0.11.4")).toBe(true);
	});

	test("orders prerelease identifiers by semver's rules", () => {
		expect(isNewerVersion("0.12.0-beta.2", "0.12.0-beta.1")).toBe(true);
		expect(isNewerVersion("0.12.0-beta.10", "0.12.0-beta.9")).toBe(true);
		expect(isNewerVersion("0.12.0-beta", "0.12.0-alpha")).toBe(true);
		expect(isNewerVersion("0.12.0-alpha.1", "0.12.0-alpha")).toBe(true);
		expect(isNewerVersion("0.12.0-alpha.beta", "0.12.0-alpha.1")).toBe(true);
		expect(isNewerVersion("0.12.0-rc.1", "0.12.0-beta.11")).toBe(true);
	});

	test("never announces an upgrade from a payload that does not parse", () => {
		expect(isNewerVersion("latest", "0.11.4")).toBe(false);
		expect(isNewerVersion("", "0.11.4")).toBe(false);
		expect(isNewerVersion("0.12.0", "")).toBe(false);
		expect(isNewerVersion("0.12.0", "not-a-version")).toBe(false);
	});
});
