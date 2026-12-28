/**
 * The two host patches: the one way bytefly replaces a host method, the
 * package-update suppression and the release-notice shim, and the lifecycle
 * that installs and restores them around a session.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { patchPrototypeMethod } from "./patch.ts";
import { registerPiRelease, type ReleaseDeps } from "./release.ts";
import { createUpdateState, type UpdateSource } from "./state.ts";
import {
	suppressPiPackageUpdates,
	suppressPiReleaseNotice,
	type PackageManagerPrototype,
	type ReleaseNoticeShim,
} from "./suppress.ts";
import type { PackageUpdate, PiRelease, ReleaseNoticePrototype } from "./types.ts";

const UPDATE: PackageUpdate = {
	source: "npm:@gavin-hu/pi-bytefly",
	displayName: "@gavin-hu/pi-bytefly",
	type: "npm",
	scope: "user",
};

type Handler = (event: Record<string, unknown>, ctx: ExtensionContext) => unknown;

function fakePi(): {
	pi: ExtensionAPI;
	messages: unknown[];
	emit(event: "session_start" | "session_shutdown", ctx: ExtensionContext): Promise<void>;
} {
	const handlers = new Map<string, Handler[]>();
	const messages: unknown[] = [];
	const pi = {
		on: (event: string, handler: Handler) => {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
		},
		sendMessage: (message: unknown) => {
			messages.push(message);
		},
	} as unknown as ExtensionAPI;
	return {
		pi,
		messages,
		emit: async (event, ctx) => {
			for (const handler of handlers.get(event) ?? []) await handler({}, ctx);
		},
	};
}

function ctxOf(mode: string): ExtensionContext {
	return { mode } as unknown as ExtensionContext;
}

describe("patchPrototypeMethod", () => {
	test("installs a replacement carrying the original, and restore puts the original back once", () => {
		const proto = {
			work(this: { name: string }): string {
				return `original ${this.name}`;
			},
		};
		let calls = 0;
		const patch = patchPrototypeMethod(proto, "work", function (this: { name: string }): string {
			calls += 1;
			return `patched ${this.name}`;
		});
		expect(patch.original).toBeDefined();
		expect(proto.work.call({ name: "a" })).toBe("patched a");
		expect(calls).toBe(1);
		patch.restore();
		expect(proto.work.call({ name: "a" })).toBe("original a");
		patch.restore();
		expect(proto.work.call({ name: "a" })).toBe("original a");
	});

	test("a second call on the same target reuses the installed patch", () => {
		const proto = { work: (): string => "original" };
		const replacement = (): string => "patched";
		const first = patchPrototypeMethod(proto, "work", replacement);
		const second = patchPrototypeMethod(proto, "work", replacement);
		expect(second).toBe(first);
		first.restore();
		expect(proto.work()).toBe("original");
	});

	test("a method the host does not have makes the patch inert", () => {
		const proto: { missing?: () => void } = {};
		const patch = patchPrototypeMethod(proto, "missing", () => {});
		expect(patch.original).toBeUndefined();
		expect(proto.missing).toBeUndefined();
		patch.restore();
		expect(proto.missing).toBeUndefined();
	});

	test("restore leaves a method a later patch replaced alone", () => {
		const proto = { work: (): string => "original" };
		const patch = patchPrototypeMethod(proto, "work", () => "first");
		proto.work = () => "later";
		patch.restore();
		expect(proto.work()).toBe("later");
	});
});

describe("suppressPiPackageUpdates", () => {
	test("reports nothing on the patched prototype while its check still calls the original", async () => {
		const proto = {
			async checkForAvailableUpdates(this: { manager: string }): Promise<PackageUpdate[]> {
				return [{ ...UPDATE, scope: "project", source: this.manager }];
			},
		} as unknown as PackageManagerPrototype;
		const suppression = suppressPiPackageUpdates(proto);
		expect(suppression.supported).toBe(true);
		expect(await proto.checkForAvailableUpdates({} as never)).toEqual([]);
		expect(await suppression.check({ manager: "m1" } as never)).toEqual([
			{ ...UPDATE, scope: "project", source: "m1" },
		]);
		suppression.restore();
		expect(await proto.checkForAvailableUpdates.call({ manager: "m2" } as never, {} as never)).toEqual([
			{ ...UPDATE, scope: "project", source: "m2" },
		]);
	});

	test("an absent method gives an inert suppression whose check answers an empty list", async () => {
		const proto = {} as unknown as PackageManagerPrototype;
		const suppression = suppressPiPackageUpdates(proto);
		expect(suppression.supported).toBe(false);
		expect(await suppression.check({} as never)).toEqual([]);
		suppression.restore();
	});
});

describe("suppressPiReleaseNotice", () => {
	test("hands Pi's release to the callback and restores the method on request", () => {
		const seen: PiRelease[] = [];
		const proto = {
			showNewVersionNotification(release: PiRelease): void {
				seen.push(release);
			},
		} as unknown as ReleaseNoticePrototype;
		const handed: PiRelease[] = [];
		const shim = suppressPiReleaseNotice((release) => handed.push(release), proto);
		expect(shim.supported).toBe(true);
		proto.showNewVersionNotification({ version: "9.8.7" });
		expect(handed).toEqual([{ version: "9.8.7" }]);
		expect(seen).toEqual([]);
		shim.restore();
		proto.showNewVersionNotification({ version: "9.9.0" });
		expect(seen).toEqual([{ version: "9.9.0" }]);
	});

	test("a throwing callback falls back to Pi's own method", () => {
		const seen: PiRelease[] = [];
		const proto = {
			showNewVersionNotification(this: ReleaseNoticePrototype, release: PiRelease): void {
				seen.push(release);
			},
		};
		const shim: ReleaseNoticeShim = suppressPiReleaseNotice(() => {
			throw new Error("renderer broke");
		}, proto as ReleaseNoticePrototype);
		proto.showNewVersionNotification({ version: "9.8.7" });
		expect(seen).toEqual([{ version: "9.8.7" }]);
		shim.restore();
	});

	test("a host without the method is left untouched", () => {
		const proto = {} as ReleaseNoticePrototype;
		const shim = suppressPiReleaseNotice(() => {}, proto);
		expect(shim.supported).toBe(false);
		expect(Object.keys(proto)).toEqual([]);
		shim.restore();
	});
});

describe("registerPiRelease", () => {
	function harness(mode: string, prototype: ReleaseNoticePrototype, currentVersion = "1.0.0", onUpdate?: () => void) {
		const fake = fakePi();
		const store: UpdateSource = createUpdateState();
		const deps: ReleaseDeps = { prototype, currentVersion, onUpdate };
		registerPiRelease(fake.pi, store, deps);
		return { ...fake, store, ctx: ctxOf(mode) };
	}

	test("patches in a tui session, records the release once and restores on shutdown", async () => {
		const seen: PiRelease[] = [];
		const proto = {
			showNewVersionNotification(release: PiRelease): void {
				seen.push(release);
			},
		} as unknown as ReleaseNoticePrototype;
		let repaints = 0;
		const h = harness("tui", proto, "1.0.0", () => {
			repaints += 1;
		});
		await h.emit("session_start", h.ctx);
		proto.showNewVersionNotification({ version: "9.8.7" });
		expect(h.store.latest()).toBe("9.8.7");
		expect(repaints).toBe(1);
		expect(h.messages).toHaveLength(1);
		proto.showNewVersionNotification({ version: "9.8.7" });
		expect(h.messages).toHaveLength(1);
		await h.emit("session_shutdown", h.ctx);
		expect(h.store.latest()).toBeUndefined();
		proto.showNewVersionNotification({ version: "9.9.0" });
		expect(seen).toEqual([{ version: "9.9.0" }]);
		expect(h.store.latest()).toBeUndefined();
	});

	test("installs no shim outside tui and drops what a late release wrote", async () => {
		const proto = {
			showNewVersionNotification(release: PiRelease): void {
				expect(release.version).not.toBe("");
			},
		} as unknown as ReleaseNoticePrototype;
		const h = harness("rpc", proto);
		await h.emit("session_start", h.ctx);
		expect(Object.keys(proto)).toEqual(["showNewVersionNotification"]);
		expect(h.store.latest()).toBeUndefined();
		expect(h.messages).toEqual([]);
		await h.emit("session_shutdown", h.ctx);
	});

	test("a second session in the same load reuses the installed shim", async () => {
		const releases: PiRelease[] = [];
		const proto = {
			showNewVersionNotification(release: PiRelease): void {
				releases.push(release);
			},
		} as unknown as ReleaseNoticePrototype;
		const h = harness("tui", proto);
		await h.emit("session_start", h.ctx);
		await h.emit("session_start", h.ctx);
		proto.showNewVersionNotification({ version: "9.8.7" });
		expect(releases).toEqual([]);
		expect(h.messages).toHaveLength(1);
	});

	test("a tui session with a missing host method posts one fallback notice", async () => {
		const proto = {} as ReleaseNoticePrototype;
		const h = harness("tui", proto);
		await h.emit("session_start", h.ctx);
		expect(h.messages).toHaveLength(1);
		const notice = h.messages[0] as { details: { title: string; severity?: string; items?: unknown[] } };
		expect(notice.details.title).toBe("host update hook changed");
		expect(notice.details.severity).toBe("warn");
		expect(notice.details.items).toHaveLength(2);
		await h.emit("session_start", h.ctx);
		expect(h.messages).toHaveLength(1);
		await h.emit("session_shutdown", h.ctx);
	});

	test("a non-tui session with a missing host method posts no fallback notice", async () => {
		const h = harness("rpc", {} as ReleaseNoticePrototype);
		await h.emit("session_start", h.ctx);
		expect(h.messages).toEqual([]);
	});
});
