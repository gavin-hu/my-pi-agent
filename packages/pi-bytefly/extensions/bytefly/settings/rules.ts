/**
 * The declarative rule a setting row states: what a value must be for the row to store it, and
 * how a stated value reads without importing its owner's normalizer.
 *
 * Every rule is data from the contribution contract; this module turns it into the refusal a
 * screen shows and the normalized leaf the screen reads. Nothing here names another extension or
 * its records.
 */

import { overLimit } from "@gavin-hu/pi-bytefly/lib/base/copy.ts";
import { clampInteger } from "@gavin-hu/pi-bytefly/lib/base/value.ts";
import type { SettingOption, SettingValidation } from "@gavin-hu/pi-bytefly/lib/host/settings.ts";

/** The fields a text row needs to validate a typed value. */
export interface TextSetting {
	label: string;
	kind: "boolean" | "enum" | "text";
	maxLength?: number;
	validation?: SettingValidation;
}

/** The fields a bytefly row needs to read a stated leaf. */
export interface DeclaredSetting extends TextSetting {
	fallback: string;
	json?: "boolean" | "number" | "list";
	options: readonly SettingOption[];
	emptyLabel?: string;
}

/** Why `raw` cannot be stored for this text row, or `undefined` when it can. */
export function validateText(row: TextSetting, raw: string): string | undefined {
	if (row.kind !== "text") return `${row.label} is not a text setting.`;
	if (row.maxLength !== undefined && raw.length > row.maxLength) {
		return overLimit(row.label, raw.length, row.maxLength);
	}
	const validation = row.validation;
	if (validation === undefined) return undefined;
	switch (validation.kind) {
		case "integer": {
			const text = raw.trim();
			if (!/^\d+$/.test(text)) return `Use a whole number, ${validation.min} to ${validation.max}.`;
			const value = Number(text);
			if (value < validation.min || value > validation.max) {
				return `Out of range: ${validation.min} to ${validation.max}.`;
			}
			return undefined;
		}
		case "list": {
			const entries = splitList(raw);
			const maxItemLength = validation.maxItemLength;
			if (maxItemLength !== undefined) {
				const long = entries.find((entry) => entry.length > maxItemLength);
				if (long !== undefined) {
					return overLimit(`an entry "${long}"`, long.length, maxItemLength);
				}
			}
			if (validation.maxItems !== undefined && entries.length > validation.maxItems) {
				return `A list holds at most ${validation.maxItems} entries.`;
			}
			if (validation.unique === true && new Set(entries).size !== entries.length) {
				return "An entry is stated twice.";
			}
			return undefined;
		}
		case "enum": {
			const value = raw.trim();
			return validation.values.includes(value) ? undefined : `Use one of: ${validation.values.join(", ")}.`;
		}
		case "regex": {
			const pattern = new RegExp(validation.pattern, validation.flags);
			return pattern.test(raw) ? undefined : (validation.message ?? `${row.label} does not match the required format.`);
		}
	}
}

/** The value a row shows for a leaf read outside its own normalizer, normalized by its rule. */
export function declaredLeaf(row: DeclaredSetting, leaf: unknown): string {
	if (leaf === undefined) return row.fallback;
	const validation = row.validation;
	if (validation?.kind === "integer") {
		return String(clampInteger(leaf, Number(row.fallback), validation.min, validation.max));
	}
	if (validation?.kind === "enum") {
		const value = String(leaf);
		return validation.values.includes(value) ? value : row.fallback;
	}
	if (row.kind === "enum" && row.options.length > 0) {
		const value = String(leaf);
		return row.options.some((option) => option.value === value) ? value : row.fallback;
	}
	if (row.json === "list" || validation?.kind === "list") {
		const text = Array.isArray(leaf)
			? leaf.filter((entry): entry is string => typeof entry === "string").join(",")
			: String(leaf);
		let entries = splitList(text);
		if (validation?.kind === "list") {
			if (validation.maxItemLength !== undefined) {
				entries = entries.map((entry) => entry.slice(0, validation.maxItemLength));
			}
			if (validation.unique === true) entries = [...new Set(entries)];
			if (validation.maxItems !== undefined) entries = entries.slice(0, validation.maxItems);
		}
		return entries.join(",");
	}
	if (validation?.kind === "regex") {
		const value = String(leaf);
		const pattern = new RegExp(validation.pattern, validation.flags);
		return pattern.test(value) ? value : row.fallback;
	}
	if (row.json === "boolean") {
		if (leaf === true || leaf === "true") return "true";
		if (leaf === false || leaf === "false") return "false";
		return row.fallback;
	}
	return String(leaf);
}

/**
 * A row's list value: the comma-separated text the editor holds, as the entries it states.
 *
 * Lower-cased and trimmed on the way in, because a list is addressed without case and the
 * file should read the way its vocabulary spells it.
 */
export function splitList(raw: string): string[] {
	return raw
		.split(",")
		.map((entry) => entry.trim().toLowerCase())
		.filter((entry) => entry !== "");
}
