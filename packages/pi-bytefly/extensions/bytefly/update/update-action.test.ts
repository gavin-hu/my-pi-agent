/**
 * The one action: applying an update through the same register, and what it reports when the
 * manager refuses.
 */

import { describe, expect, test } from "bun:test";
import { updateOutcomeText } from "./format.ts";
import type { PackageUpdate } from "./types.ts";
import { bootUpdate, NEWER, OWN } from "../../../../../test/helpers/fixtures/update.ts";

describe("update action", () => {
	test("applies through Pi's manager, then re-reads what is left", async () => {
		const list: PackageUpdate[] = [OWN];
		const booted = bootUpdate({ updates: list, latest: NEWER });
		await booted.start();
		expect(booted.state.latest()).toBe(NEWER);

		// The install replaced the version the snapshot described.
		list.length = 0;
		expect(await booted.handle.apply()).toEqual({ kind: "updated", pending: false });
		expect(booted.applies).toHaveLength(1);
		expect(booted.state.latest()).toBeUndefined();
		expect(booted.cache.read()?.updates).toEqual([]);
	});

	test("says a package is still behind when the manager succeeded over it", async () => {
		const booted = bootUpdate({ updates: [OWN], latest: NEWER });
		await booted.start();
		expect(await booted.handle.apply()).toEqual({ kind: "updated", pending: true });
	});

	test("reports a failed install with the manager's own message", async () => {
		const booted = bootUpdate({ updates: [OWN], latest: NEWER, applyFails: true });
		await booted.start();
		expect(await booted.handle.apply()).toEqual({ kind: "update-failed", reason: "npm exited 1" });
	});

	test("does nothing while offline", async () => {
		const booted = bootUpdate({ updates: [OWN], latest: NEWER, offline: true });
		await booted.start();
		expect(await booted.handle.apply()).toEqual({ kind: "offline" });
		expect(booted.applies).toHaveLength(0);
	});

	test("refuses before a session start gave it a context", async () => {
		const booted = bootUpdate({ updates: [OWN], latest: NEWER });
		expect(await booted.handle.apply()).toEqual({ kind: "failed" });
		expect(booted.applies).toHaveLength(0);
	});

	test("prints the reload line, the pending case, and the failure", () => {
		const updated = updateOutcomeText({ kind: "updated", pending: false }, "0.18.0");
		expect(updated.severity).toBe("info");
		expect(updated.text).toContain("reload");

		const pending = updateOutcomeText({ kind: "updated", pending: true }, "0.18.0");
		expect(pending.severity).toBe("warning");
		expect(pending.text).toContain("/bytefly update");

		const failed = updateOutcomeText({ kind: "update-failed", reason: "npm exited 1" }, "0.18.0");
		expect(failed.severity).toBe("warning");
		expect(failed.text).toContain("npm exited 1");
	});
});
