/**
 * Shared types and host seams for the resource picker.
 *
 * The manager lists and toggles the two resource types the screen offers:
 * extensions and skills. Every host capability it needs is behind a small
 * interface here so the pure logic can be tested without a Pi runtime:
 * `ResourceResolver` wraps package resolution, and `Discovery` is the pair of
 * views (global and effective) each kind is shown from. The settings-file seam
 * itself lives under `settings/store.ts`.
 */

import type { ResolvedResource } from "@earendil-works/pi-coding-agent";
import type { SettingsStore } from "../settings/store.ts";

/** One resolved resource and where it came from. */
export type ResourceItem = ResolvedResource;

/** The resource types the picker can list and toggle. */
export type ResourceKind = "extensions" | "skills";

/** Both resource arrays Pi resolves in one pass. */
export interface ResolvedResources {
	extensions: ResourceItem[];
	skills: ResourceItem[];
}

/** A flattened list row: a source-group header or a resource item. */
export type Entry =
	| { kind: "group"; key: string; label: string; count: number }
	| { kind: "item"; key: string; item: ResourceItem; label: string };

/** Resolves every configured package into its resource lists. */
export interface ResourceResolver {
	resolve(): Promise<ResolvedResources>;
}

/** One resource kind's two views: personal settings, and what the session sees. */
export interface ResourceViews {
	/** Resources as configured by personal settings only. */
	global: ResourceItem[];
	/** Resources as the session actually sees them (project applied when trusted). */
	effective: ResourceItem[];
}

/** Both settings views plus the stores a toggle writes through. */
export interface Discovery {
	extensions: ResourceViews;
	skills: ResourceViews;
	stores: { global: SettingsStore; project: SettingsStore };
	/** Whether the project settings file may be read and written. */
	trusted: boolean;
}
