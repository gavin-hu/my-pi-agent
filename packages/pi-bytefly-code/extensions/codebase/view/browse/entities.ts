/**
 * Character references for the browse Markdown and raw-HTML renderers.
 *
 * One table and one numeric decoder for both paths: a Markdown entity and an HTML attribute value
 * resolve `&#N;`, `&#xN;` and the named references the same way, so a reference cannot mean one
 * character in prose and another inside a tag.
 */

import { decodeCodePoint } from "@gavin-hu/pi-bytefly/lib/base/escape.ts";

/**
 * The named character references common enough to matter in a README. Anything outside this set
 * stays literal; numeric references are always decoded.
 */
export const NAMED_ENTITIES: Readonly<Record<string, string>> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: "\u00a0",
	copy: "©",
	reg: "®",
	trade: "™",
	hellip: "…",
	mdash: "—",
	ndash: "–",
	lsquo: "‘",
	rsquo: "’",
	ldquo: "“",
	rdquo: "”",
	laquo: "«",
	raquo: "»",
	times: "×",
	divide: "÷",
	middot: "·",
	bull: "•",
	deg: "°",
	plusmn: "±",
	dagger: "†",
	sect: "§",
	para: "¶",
	euro: "€",
	pound: "£",
	yen: "¥",
	cent: "¢",
	larr: "←",
	rarr: "→",
	harr: "↔",
	le: "≤",
	ge: "≥",
	ne: "≠",
	asymp: "≈",
	sup2: "²",
	sup3: "³",
	frac12: "½",
	frac14: "¼",
	frac34: "¾",
};

/** The five XML references an HTML attribute value may carry, decoded. */
const ATTRIBUTE_ENTITIES: Readonly<Record<string, string>> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
};

const ATTRIBUTE_ENTITY = /&(?:#([0-9]{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]+));/g;

export interface Entity {
	value: string;
	length: number;
}

/**
 * Match a numeric or named character reference at `start`. Decoding happens in the inline scanner
 * rather than a pre-pass so an entity cannot become Markdown syntax: `&#42;x&#42;` stays the
 * literal text `*x*`.
 */
export function matchEntity(text: string, start: number): Entity | undefined {
	const match = /^&(?:#([0-9]{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]{1,31}));/.exec(text.slice(start));
	if (!match) return undefined;
	let value: string | undefined;
	if (match[1] !== undefined) value = decodeCodePoint(Number(match[1]));
	else if (match[2] !== undefined) value = decodeCodePoint(Number.parseInt(match[2], 16));
	else if (match[3] !== undefined && Object.hasOwn(NAMED_ENTITIES, match[3])) value = NAMED_ENTITIES[match[3]];
	if (value === undefined) return undefined;
	return { value, length: match[0].length };
}

/** Decode the five XML references and numeric ones inside an HTML attribute value. */
export function decodeAttributeEntities(value: string): string {
	return value.replace(
		ATTRIBUTE_ENTITY,
		(match, decimal: string | undefined, hex: string | undefined, named: string | undefined) => {
			if (decimal !== undefined) return decodeCodePoint(Number(decimal));
			if (hex !== undefined) return decodeCodePoint(Number.parseInt(hex, 16));
			if (named !== undefined && Object.hasOwn(ATTRIBUTE_ENTITIES, named)) return ATTRIBUTE_ENTITIES[named];
			return match;
		},
	);
}
