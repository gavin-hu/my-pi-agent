/**
 * The settings contribution contract: what a facet pack adds to the `/bytefly` catalogue.
 *
 * Base owns only its own rows. A facet contributes declarative descriptors — no normalizer or
 * validator function crosses the bus — and base renders, reads and validates them by the shared
 * rule kinds below. Rows arrive over `pi.events`, collected when the settings screen opens, so a
 * pack that is not loaded contributes nothing.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** EventBus channel: `/bytefly` asks every loaded extension for its settings rows. */
export const SETTINGS_CONTRIBUTION_CHANNEL = "my-pi-agent/settings-contribution";

/** One curated value a row can take. */
export interface SettingOption {
	value: string;
	label: string;
}

/** The declarative rule a text row's value must satisfy. */
export type SettingValidation =
	| { readonly kind: "integer"; readonly min: number; readonly max: number }
	| {
			readonly kind: "list";
			readonly maxItems?: number;
			readonly maxItemLength?: number;
			readonly unique?: boolean;
	  }
	| { readonly kind: "enum"; readonly values: readonly string[] }
	| { readonly kind: "regex"; readonly pattern: string; readonly flags?: string; readonly message?: string };

/** One setting row a facet contributes to the catalogue. */
export interface SettingRowContribution {
	/** Stable identity, also the focus key. */
	readonly id: string;
	/** The heading this row is listed under. */
	readonly group: string;
	readonly label: string;
	readonly description: string;
	/** Where the value is stored: Pi's app settings or a `bytefly.json` leaf. */
	readonly source: "app" | "bytefly";
	readonly kind: "boolean" | "enum" | "text";
	/** Curated values, in cycle order; empty or absent for a text row. */
	readonly options?: readonly SettingOption[];
	/** The value shown when neither file sets the key. */
	readonly fallback: string;
	/** The JSON type the row stores; string when omitted. */
	readonly json?: "boolean" | "number" | "list";
	/** Where a `bytefly` row lives: a section, and the path to its leaf. */
	readonly config?: { readonly section: string; readonly path: readonly string[] };
	/** A personal-file choice: Global is the only scope that writes it. */
	readonly globalOnly?: true;
	/** For `kind: "text"`: the longest accepted value. */
	readonly maxLength?: number;
	/** For `kind: "text"`: the rule the value must satisfy. */
	readonly validation?: SettingValidation;
	/** For `json: "list"`: the display label for an empty list. */
	readonly emptyLabel?: string;
}

/** One facet's answer to the settings bus. */
export interface SettingsContribution {
	readonly rows: readonly SettingRowContribution[];
}

/** Payload on {@link SETTINGS_CONTRIBUTION_CHANNEL}: the one door a facet answers through. */
export interface SettingsContributionEvent {
	/** Add one facet's settings contribution. */
	add(contribution: SettingsContribution): void;
}

/** Ask every loaded extension for its settings rows, synchronously over `pi.events`. */
export function collectSettingsContributions(
	pi: Partial<Pick<ExtensionAPI, "events">>,
): readonly SettingsContribution[] {
	const collected: SettingsContribution[] = [];
	const events = pi.events as unknown as { emit?: (channel: string, data: unknown) => void } | undefined;
	if (typeof events?.emit !== "function") return collected;
	events.emit(SETTINGS_CONTRIBUTION_CHANNEL, {
		add: (contribution: SettingsContribution) => {
			collected.push(contribution);
		},
	});
	return collected;
}

/** Answer settings collect requests with one pack's rows; returns the unsubscribe. */
export function registerSettingsContribution(
	pi: Partial<Pick<ExtensionAPI, "events">>,
	contribution: SettingsContribution,
): () => void {
	const events = pi.events as unknown as
		| {
				on?: (channel: string, handler: (data: unknown) => void) => () => void;
		  }
		| undefined;
	if (typeof events?.on !== "function") return () => {};
	return events.on(SETTINGS_CONTRIBUTION_CHANNEL, (data: unknown) => {
		if (typeof data !== "object" || data === null) return;
		const add = (data as { add?: unknown }).add;
		if (typeof add !== "function") return;
		add(contribution);
	});
}
