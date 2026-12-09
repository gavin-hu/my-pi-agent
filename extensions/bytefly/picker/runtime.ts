/**
 * Stateful core of the resource picker, independent of rendering.
 *
 * Owns the active write scope and the live copies of both kinds' views,
 * computes toggles through the pure `toggle.ts` helpers, and persists them
 * through the scope's `SettingsStore`. The TUI subscribes with `onChange` and
 * reads `items(kind)` on every render, so it stays a derived view of this state.
 */

import type { PackageSource } from "@earendil-works/pi-coding-agent";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { join } from "node:path";
import { withPending, writeFileLabel, type PendingWrite } from "./pending.ts";
import { getDisplayName, getPackageResourcePattern, getResourcePattern, resourceKey } from "./resources.ts";
import {
	clearProjectPackages,
	clearProjectTopLevelList,
	nextGlobalPackages,
	nextProjectPackages,
	nextProjectTopLevelList,
	nextTopLevelList,
} from "./toggle.ts";
import type {
	Discovery,
	ResourceItem,
	ResourceKind,
	Settings,
	SettingsFailure,
	SettingsStore,
	WriteScope,
} from "./types.ts";

export interface RuntimeDeps {
	discovery: Discovery;
	cwd: string;
	agentDir: string;
	onError?: (message: string) => void;
	/**
	 * The scope the last invocation left, when the screen has a record of one.
	 *
	 * Absent is the ordinary first run, and {@link openingScope} answers the shipped default.
	 */
	remembered?: WriteScope;
	/**
	 * Record a flip, so the next `/bytefly` opens on it.
	 *
	 * The screen supplies this and decides where it lands; the runtime only knows that a
	 * flip happened, once, after the value changed. Absent for every suite that drives the
	 * runtime in memory.
	 */
	remember?: (scope: WriteScope) => void;
}

export interface PickerRuntime {
	scope(): WriteScope;
	setScope(scope: WriteScope): void;
	items(kind: ResourceKind): ResourceItem[];
	disabledCount(kind: ResourceKind): number;
	projectAvailable(): boolean;
	isDirty(): boolean;
	/** The writes that landed in a file and are waiting for a reload, in the order they were made. */
	pending(): readonly PendingWrite[];
	/** Forget them: the reload applied every one. */
	markApplied(): void;
	toggle(kind: ResourceKind, item: ResourceItem): Promise<void>;
	/** Drop `item`'s project override in Project scope; a no-op when it has none. */
	clearOverride(kind: ResourceKind, item: ResourceItem): Promise<void>;
	onChange(listener: () => void): () => void;
}

/** The store a scope writes through. */
function storeFor(discovery: Discovery, scope: WriteScope): SettingsStore {
	return scope === "global" ? discovery.stores.global : discovery.stores.project;
}

/** The settings file a resource write lands in, in the scope's own layer. */
function settingsFile(scope: WriteScope, cwd: string, agentDir: string): string {
	return scope === "global" ? join(agentDir, "settings.json") : join(cwd, CONFIG_DIR_NAME, "settings.json");
}

/** Whether two rows name the same resource, for an inherited-state lookup. */
function sameResource(left: ResourceItem, right: ResourceItem): boolean {
	return left.metadata.source === right.metadata.source && left.path === right.path;
}

/**
 * The package list one document holds, which is what a toggle in that scope edits.
 *
 * Pi's `getPackages()` reads the merged document instead, and a project file that
 * sets no `packages` key reads as the personal list — so a project write starting
 * from it would copy every personal entry into a file people commit.
 */
function packagesIn(store: SettingsStore, scope: WriteScope): PackageSource[] {
	const settings = scope === "global" ? store.globalSettings() : store.projectSettings();
	return settings.packages ?? [];
}

/** A store failure as one line, naming the file it was about when the store knows it. */
function describeFailure(failure: SettingsFailure): string {
	return failure.path ? `${failure.path}: ${failure.error.message}` : failure.error.message;
}

/** How one resource kind is stored: its settings list and the writers beside it. */
interface ResourceOps {
	read(settings: Settings): string[];
	write(store: SettingsStore, paths: string[]): void;
	writeProject(store: SettingsStore, paths: string[]): void;
}

/** The two settings keys the picker toggles, and their setters. */
const RESOURCE_OPS: Record<ResourceKind, ResourceOps> = {
	extensions: {
		read: (settings) => settings.extensions ?? [],
		write: (store, paths) => store.setExtensionPaths(paths),
		writeProject: (store, paths) => store.setProjectExtensionPaths(paths),
	},
	skills: {
		read: (settings) => settings.skills ?? [],
		write: (store, paths) => store.setSkillPaths(paths),
		writeProject: (store, paths) => store.setProjectSkillPaths(paths),
	},
};

/** A fresh copy of one list, so a toggle mutates this runtime's view. */
function copies(items: readonly ResourceItem[]): ResourceItem[] {
	return items.map((item) => ({ ...item }));
}

/**
 * The scope a screen opens on: trust first, then what was remembered, then the shipped default.
 *
 * Trust comes first because an untrusted project has no project store to write, so a
 * remembered `project` can never be honoured there — the record is state, and the trust
 * decision is not its to make. The default is Project in a trusted project: the layer the
 * session runs and the one the repository keeps.
 */
export function openingScope(remembered: WriteScope | undefined, trusted: boolean): WriteScope {
	if (!trusted) return "global";
	return remembered ?? "project";
}

export function createPickerRuntime(deps: RuntimeDeps): PickerRuntime {
	const { discovery, cwd, agentDir } = deps;
	// A trusted project is where a change belongs; an untrusted one has no store to write to,
	// so Global is the only scope there. What the last invocation left is honoured in between.
	let scope: WriteScope = openingScope(deps.remembered, discovery.trusted);
	/** The writes waiting for a reload, oldest first: the set of unapplied changes, not a log. */
	let pending: PendingWrite[] = [];
	const listeners = new Set<() => void>();
	const views: Record<WriteScope, Record<ResourceKind, ResourceItem[]>> = {
		global: { extensions: copies(discovery.extensions.global), skills: copies(discovery.skills.global) },
		project: { extensions: copies(discovery.extensions.effective), skills: copies(discovery.skills.effective) },
	};

	const current = (kind: ResourceKind): ResourceItem[] => views[scope][kind];

	const emit = (): void => {
		for (const listener of listeners) listener();
	};

	const persistGlobal = (kind: ResourceKind, item: ResourceItem, enabled: boolean): void => {
		const store = storeFor(discovery, "global");
		const ops = RESOURCE_OPS[kind];
		if (item.metadata.origin === "top-level") {
			const pattern = getResourcePattern(item, cwd, agentDir);
			ops.write(store, nextTopLevelList(ops.read(store.globalSettings()), pattern, enabled));
			return;
		}
		const pattern = getPackageResourcePattern(item);
		store.setPackages(nextGlobalPackages(packagesIn(store, "global"), item.metadata.source, pattern, enabled, kind));
	};

	const persistProject = (kind: ResourceKind, item: ResourceItem, enabled: boolean): void => {
		const store = storeFor(discovery, "project");
		const ops = RESOURCE_OPS[kind];
		if (item.metadata.origin === "top-level") {
			const currentPaths = ops.read(store.projectSettings());
			ops.writeProject(store, nextProjectTopLevelList(currentPaths, item, enabled, cwd, agentDir));
			return;
		}
		store.setProjectPackages(nextProjectPackages(packagesIn(store, "project"), item, enabled, cwd, agentDir, kind));
	};

	/**
	 * The write that drops `item`'s project override, or `undefined` when it has none:
	 * an absent override must not dirty the file on a stray key press.
	 */
	const overrideWrite = (kind: ResourceKind, item: ResourceItem): (() => void) | undefined => {
		const store = storeFor(discovery, "project");
		const ops = RESOURCE_OPS[kind];
		if (item.metadata.origin === "top-level") {
			const paths = ops.read(store.projectSettings());
			const next = clearProjectTopLevelList(paths, item, cwd, agentDir);
			return next === paths ? undefined : () => ops.writeProject(store, next);
		}
		const packages = packagesIn(store, "project");
		const next = clearProjectPackages(packages, item, cwd, agentDir, kind);
		return next === packages ? undefined : () => store.setProjectPackages(next);
	};

	/**
	 * Write through `store`, and say why the write did not land.
	 *
	 * `flush()` never rejects — Pi records a failed write on `drainErrors()` — so the
	 * only proof a write landed is that nothing comes back from it. The store is
	 * re-read first, because a file it cannot read now would take the write in memory
	 * and then drop it on the way to the file; and re-read after a failure, because a
	 * setter changes the document before the queued write runs, so the store would
	 * otherwise hand the next read a value the file never took.
	 */
	const land = async (store: SettingsStore, write: () => void): Promise<string | undefined> => {
		const unreadable = (await store.reload())[0];
		if (unreadable !== undefined) return describeFailure(unreadable);
		try {
			write();
			await store.flush();
		} catch (error) {
			await store.reload();
			return error instanceof Error ? error.message : String(error);
		}
		const rejected = store.drainErrors()[0];
		if (rejected === undefined) return undefined;
		await store.reload();
		return describeFailure(rejected);
	};

	return {
		scope: () => scope,
		setScope: (next) => {
			if (next === "project" && !discovery.trusted) return;
			if (next === scope) return;
			scope = next;
			// Remembered here rather than by a caller, so one place knows when a flip happened:
			// after both refusals, and never for the value the screen already had.
			deps.remember?.(next);
			emit();
		},
		items: current,
		disabledCount: (kind) => current(kind).filter((item) => !item.enabled).length,
		projectAvailable: () => discovery.trusted,
		isDirty: () => pending.length > 0,
		pending: () => pending,
		markApplied: () => {
			pending = [];
			emit();
		},
		toggle: async (kind, item) => {
			const enabled = !item.enabled;
			const store = storeFor(discovery, scope);
			const failure = await land(store, () => {
				if (scope === "global") persistGlobal(kind, item, enabled);
				else persistProject(kind, item, enabled);
			});
			if (failure !== undefined) {
				deps.onError?.(failure);
				return;
			}

			item.enabled = enabled;
			pending = withPending(pending, {
				key: resourceKey(item),
				section: kind,
				label: getDisplayName(item, kind),
				scope,
				file: writeFileLabel(scope, settingsFile(scope, cwd, agentDir), cwd),
				from: enabled ? "off" : "on",
				to: enabled ? "on" : "off",
			});
			emit();
		},
		clearOverride: async (kind, item) => {
			if (scope !== "project") {
				deps.onError?.("Overrides are cleared in Project scope; switch with s.");
				return;
			}
			const store = storeFor(discovery, "project");
			const write = overrideWrite(kind, item);
			if (write === undefined) {
				deps.onError?.(`No project override for ${getDisplayName(item, kind)}.`);
				return;
			}
			const failure = await land(store, write);
			if (failure !== undefined) {
				deps.onError?.(failure);
				return;
			}
			// With the override gone the row shows the inherited state again; a
			// project-only resource has no global twin and keeps its value.

			const inherited = views.global[kind].find((entry) => sameResource(entry, item));
			if (inherited) item.enabled = inherited.enabled;
			pending = withPending(pending, {
				key: resourceKey(item),
				section: kind,
				label: getDisplayName(item, kind),
				scope: "project",
				file: writeFileLabel("project", settingsFile("project", cwd, agentDir), cwd),
				from: "project override",
				to: "inherited",
			});
			emit();
		},
		onChange: (listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
}
