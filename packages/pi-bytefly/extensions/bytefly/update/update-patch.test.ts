/**
 * Swapping a method on a prototype: the two suppressions that keep Pi quiet about its own
 * packages, and the patch that puts a method back.
 */

import { describe, expect, test } from "bun:test";
import { patchPrototypeMethod } from "./patch.ts";
import { type PackageManagerPrototype, suppressPiPackageUpdates, suppressPiReleaseNotice } from "./suppress.ts";
import type { PiRelease, ReleaseNoticePrototype } from "./types.ts";
import { UPDATES } from "../../../../../test/helpers/fixtures/update.ts";

describe("suppressPiPackageUpdates", () => {
	/** A prototype whose check returns a fixed list. */
	function fakePrototype(): PackageManagerPrototype {
		return { checkForAvailableUpdates: async () => UPDATES };
	}

	test("makes Pi's check report nothing while the captured original still works", async () => {
		const prototype = fakePrototype();
		const suppression = suppressPiPackageUpdates(prototype);
		const manager = {} as never;

		expect(await prototype.checkForAvailableUpdates(manager)).toEqual([]);
		expect(await suppression.check(manager)).toEqual(UPDATES);
	});

	test("restores the original method", async () => {
		const prototype = fakePrototype();
		const original = prototype.checkForAvailableUpdates;
		const suppression = suppressPiPackageUpdates(prototype);
		suppression.restore();

		expect(prototype.checkForAvailableUpdates).toBe(original);
		expect(await prototype.checkForAvailableUpdates({} as never)).toEqual(UPDATES);
	});

	test("a second install reuses the patch and does not restore twice over another patch", async () => {
		const prototype = fakePrototype();
		const first = suppressPiPackageUpdates(prototype);
		const installed = prototype.checkForAvailableUpdates;
		const second = suppressPiPackageUpdates(prototype);

		expect(prototype.checkForAvailableUpdates).toBe(installed);
		expect(await second.check({} as never)).toEqual(UPDATES);
		second.restore();
		second.restore();

		const replacement = async () => [];
		prototype.checkForAvailableUpdates = replacement;
		first.restore();

		expect(prototype.checkForAvailableUpdates).toBe(replacement);
	});

	test("is inert when the host method is missing", async () => {
		const prototype = {} as PackageManagerPrototype;
		const suppression = suppressPiPackageUpdates(prototype);

		expect(await suppression.check({} as never)).toEqual([]);
		expect(() => suppression.restore()).not.toThrow();
	});
});

describe("suppressPiReleaseNotice", () => {
	/** A prototype that records the release Pi would have drawn, and on which object. */
	function fakePrototype(): ReleaseNoticePrototype & { drawn: Array<{ release: PiRelease; self: unknown }> } {
		const drawn: Array<{ release: PiRelease; self: unknown }> = [];
		return {
			drawn,
			showNewVersionNotification(release) {
				drawn.push({ release, self: this });
			},
		};
	}

	test("hands the release to bytefly instead of drawing Pi's box", () => {
		const prototype = fakePrototype();
		const seen: PiRelease[] = [];
		suppressPiReleaseNotice((release) => seen.push(release), prototype);

		prototype.showNewVersionNotification({ version: "1.4.0" });

		expect(seen).toEqual([{ version: "1.4.0" }]);
		expect(prototype.drawn).toEqual([]);
	});

	test("restores Pi's method", () => {
		const prototype = fakePrototype();
		const original = prototype.showNewVersionNotification;
		const shim = suppressPiReleaseNotice(() => {}, prototype);
		shim.restore();

		expect(prototype.showNewVersionNotification).toBe(original);
	});

	test("falls back to Pi's own box when bytefly cannot draw the notice", () => {
		const prototype = fakePrototype();
		suppressPiReleaseNotice(() => {
			throw new Error("no transcript");
		}, prototype);

		expect(() => prototype.showNewVersionNotification({ version: "1.4.0" })).not.toThrow();
		expect(prototype.drawn).toHaveLength(1);
		expect(prototype.drawn[0]?.self).toBe(prototype);
	});

	test("is inert when the host has no such method, and does not install one", () => {
		const prototype = {} as ReleaseNoticePrototype;
		const seen: PiRelease[] = [];
		const shim = suppressPiReleaseNotice((release) => seen.push(release), prototype);

		expect(prototype.showNewVersionNotification).toBeUndefined();
		expect(seen).toEqual([]);
		expect(() => shim.restore()).not.toThrow();
	});
});

describe("patchPrototypeMethod", () => {
	/** A prototype with one method, so a test states only the patch it exercises. */
	function host(): { greet(): string } {
		return { greet: () => "original" };
	}

	test("installs the replacement and hands back the original", () => {
		const target = host();
		const patch = patchPrototypeMethod(target, "greet", () => "patched");

		expect(target.greet()).toBe("patched");
		expect(patch.original?.()).toBe("original");
	});

	test("restores the original once, and never over another patch", () => {
		const target = host();
		const original = target.greet;
		const patch = patchPrototypeMethod(target, "greet", () => "patched");
		patch.restore();
		expect(target.greet).toBe(original);

		const other = () => "someone else";
		patchPrototypeMethod(target, "greet", other);
		patch.restore();

		expect(target.greet).toBe(other);
	});

	test("reuses the installed patch on a second call", () => {
		const target = host();
		const first = patchPrototypeMethod(target, "greet", () => "patched");
		const installed = target.greet;
		const second = patchPrototypeMethod(target, "greet", () => "second");

		expect(second).toBe(first);
		expect(target.greet).toBe(installed);
	});

	test("is inert when the host has no such method", () => {
		const target = {} as { greet(): string };
		const patch = patchPrototypeMethod(target, "greet", () => "patched");

		expect(patch.original).toBeUndefined();
		expect(() => patch.restore()).not.toThrow();
	});
});
