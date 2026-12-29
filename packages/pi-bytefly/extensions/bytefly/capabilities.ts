/**
 * The one place a host-version capability is asked.
 *
 * Pi's extension API grows methods between versions, and a few surfaces here patch or replace
 * host methods that may be gone tomorrow. Each of those probes used to be its own optional chain
 * or try/catch at the call site, so a reader could not tell which host differences the pack
 * actually relies on. This module holds them: settings, the teardown signal, the optional UI
 * theme and editor seams, and the process-wide record of which host patches installed.
 *
 * Value-only except for the host-patch record, which lives in a process-wide slot because Pi
 * loads each extension with its own module cache.
 */

import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { processSlot } from "@gavin-hu/pi-bytefly/lib/host/process-state.ts";

/** The merged settings a host returns, or the subset this pack reads. */
export type HostSettings = Partial<ReturnType<import("@earendil-works/pi-coding-agent").ExtensionAPI["getSettings"]>>;

/** A host with the optional settings read; fakes in suites need only this. */
export interface SettingsHost {
	getSettings?(): HostSettings;
}

/** A host whose tool list is the teardown signal we read. */
export interface ToolsHost {
	getAllTools(): unknown;
}

/** A UI with the optional theme setter; older hosts may not have it. */
export interface ThemeHost {
	setTheme?(theme: string): { success: boolean; error?: string } | undefined;
}

/** One host's editor replacement slot, present only when both methods exist. */
export interface HostEditorSlot<F> {
	get(): F | undefined;
	set(factory: F | undefined): void;
}

/**
 * The merged settings this host states, or an empty object when it cannot answer.
 *
 * A host without `getSettings` is an older build rather than a failure: every caller already has
 * a fallback for an absent key. A host whose read throws is treated the same way so a settings
 * problem never takes a session start down.
 */
export function hostSettings(host: SettingsHost): HostSettings {
	try {
		const settings = host.getSettings?.();
		return settings !== null && typeof settings === "object" ? settings : {};
	} catch {
		return {};
	}
}

/**
 * Whether the host has finished tearing down the session whose context we still hold.
 *
 * Pi invalidates the old extension context synchronously with its UI reset, and `getAllTools()`
 * is the call that throws once that has happened. Keeping the probe here names the one host
 * behaviour the composer editor's reseat depends on.
 */
export function hostTornDown(host: ToolsHost): boolean {
	try {
		host.getAllTools();
		return false;
	} catch {
		return true;
	}
}

/**
 * Set the host theme when this build supports it; `undefined` means it does not.
 *
 * A success or a refusal is returned as the host stated it. A throw is caught and reported as a
 * refusal because the caller's job is a session-start fallback, not failing the start.
 */
export function applyHostTheme(ui: ThemeHost, name: string): { success: boolean; error?: string } | undefined {
	try {
		return ui.setTheme?.(name);
	} catch (error) {
		return { success: false, error: messageOf(error) };
	}
}

/**
 * The host editor replacement slot, or `undefined` when this build has no such seam.
 *
 * Both methods are checked together: a host with one and not the other cannot safely take a
 * factory and give it back, so the editor install treats that build as one to leave alone.
 */
export function hostEditorSlot<F>(ui: unknown): HostEditorSlot<F> | undefined {
	if (ui === null || typeof ui !== "object") return undefined;
	const candidate = ui as {
		getEditorComponent?: unknown;
		setEditorComponent?: unknown;
	};
	if (typeof candidate.getEditorComponent !== "function" || typeof candidate.setEditorComponent !== "function") {
		return undefined;
	}
	const target = ui as {
		getEditorComponent(): F | undefined;
		setEditorComponent(factory: F | undefined): void;
	};
	return {
		get: () => target.getEditorComponent(),
		set: (factory) => target.setEditorComponent(factory),
	};
}

/** A host patch this pack installs and records whether the host still has its method. */
export type HostPatchSurface = "package-updates" | "release-notice";

interface HostPatchRecord {
	readonly patches: Map<HostPatchSurface, boolean>;
}

const SUPPORT_KEY = "@gavin-hu/my-pi-agent/host-capabilities";

function supportRecord(): HostPatchRecord {
	return processSlot<HostPatchRecord>(SUPPORT_KEY, () => ({ patches: new Map() }));
}

/**
 * Record whether one host patch installed or fell back.
 *
 * The record is process-wide because the patches are: a later session in the same process sees
 * the same host build that the first one probed.
 */
export function recordHostPatchSupport(surface: HostPatchSurface, supported: boolean): void {
	supportRecord().patches.set(surface, supported);
}

/** Whether each recorded patch is installed, narrowed to the surfaces this pack owns. */
export function hostPatchSupport(): Partial<Record<HostPatchSurface, boolean>> {
	const out: Partial<Record<HostPatchSurface, boolean>> = {};
	for (const [surface, supported] of supportRecord().patches) out[surface] = supported;
	return out;
}

/** The surfaces whose host method was missing, so Pi's own rendering stayed in place. */
export function unsupportedHostPatches(): HostPatchSurface[] {
	const out: HostPatchSurface[] = [];
	for (const [surface, supported] of supportRecord().patches) {
		if (!supported) out.push(surface);
	}
	return out.sort();
}
