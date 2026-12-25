/**
 * `## Context`'s surface sketches: the `— surface:` line and the fence it introduces.
 *
 * A UI plan states its expected look as a fenced drawing under a surface marker:
 *
 * ````text
 * — surface: settings panel · 390 · typical
 * ```wireframe
 * BEFORE (origin/main)          AFTER (this plan)
 * ...
 * ```
 * ````
 *
 * The marker is an attribute line in Context, never a heading, so `— files:` and the section digest
 * keep one reading of the section. This module parses the blocks, counts the marks their drawings
 * carry (`+` new, `~` changed, `=` stands, `−` removed), and reports what a writer must fix and what
 * a review should point out. Value-only: the caller brings the Context body and the claims to match.
 */

import { lineAttributeOf } from "./scan.ts";

/** One `— surface:` sketch: its caption, its fence kind, and the marks its drawing carries. */
export interface PlanSurface {
	/** The surface name the caption opens with, as written. */
	name: string;
	/** The width the sketch is drawn at: a number with `px` allowed, or a viewport like `1440×900`. */
	width: string;
	/** The state the sketch shows. */
	state: string;
	/** The fence's declared kind: `wireframe` or `text`. */
	medium: "wireframe" | "text";
	/** How many `+`, `~` and `−` marks the drawing carries. */
	changes: number;
	/** How many `=` marks the drawing carries. */
	stands: number;
	/** The caption as a person reads it: `name · width · state`. */
	label: string;
	/** 0-based line within the Context body the `— surface:` line sits on. */
	line: number;
}

/** One problem a surface block or its drawing carries: the line, what was read, and the fix. */
export interface SurfaceProblem {
	/** 0-based line within the Context body, so a caller can name the document line. */
	line: number;
	/** The fixed words the caller prints; never a line number or a section name. */
	words: string;
	/** The line's own words, clipped by the caller when it prints them. */
	saw?: string;
}

/** What one Context body's surface blocks yield. */
export interface SurfaceScan {
	surfaces: PlanSurface[];
	/** Structural faults for both readers: a malformed caption, a missing or unclosed fence. */
	problems: SurfaceProblem[];
}

/** A fence the marker can introduce: `wireframe` for a drawing, `text` for a plain output. */
const SURFACE_KINDS: readonly string[] = ["wireframe", "text"];

/** The width a caption may name: a number of pixels, `px` optional (`390`, `768px`), or a viewport (`1440×900`). */
const WIDTH = /^\d+(?:px)?(?:\s*[×xX*]\s*\d+(?:px)?)?$/;

/** A fence opener or closer: up to three spaces, three or more backticks or tildes, and its info. */
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})\s*(.*?)\s*$/;

/** A surface line's caption: a name, a width and a state, joined by `·`. */
const CAPTION_SHAPE =
	"has a malformed surface line: write `— surface: <name> · <width> · <state>` — the surface, its width and the state the sketch shows, joined by `·`";

/** One fenced region of a text: where it opens and closes, its info, and the lines between. */
interface FenceRange {
	start: number;
	end: number;
	info: string;
	closed: boolean;
	body: string[];
}

/** Every fenced region, and which lines sit inside one, read once for the marker walk. */
function fencesOf(lines: readonly string[]): { fences: FenceRange[]; inside: boolean[] } {
	const fences: FenceRange[] = [];
	const inside = new Array<boolean>(lines.length).fill(false);
	let open: { marker: string; start: number; info: string } | undefined;
	for (let at = 0; at < lines.length; at += 1) {
		const line = lines[at] ?? "";
		const match = FENCE_OPEN.exec(line);
		if (open === undefined) {
			if (match !== null) {
				open = { marker: match[1] ?? "```", start: at, info: match[2] ?? "" };
				inside[at] = true;
			}
			continue;
		}
		inside[at] = true;
		if (match !== null) {
			const marker = match[1] ?? "";
			if (marker[0] === open.marker[0] && marker.length >= open.marker.length) {
				fences.push({
					start: open.start,
					end: at,
					info: open.info,
					closed: true,
					body: lines.slice(open.start + 1, at),
				});
				open = undefined;
			}
		}
	}
	if (open !== undefined) {
		fences.push({
			start: open.start,
			end: lines.length - 1,
			info: open.info,
			closed: false,
			body: lines.slice(open.start + 1),
		});
	}
	return { fences, inside };
}

/** The caption's three parts, or the words of the fix when it does not carry them. */
function captionOf(value: string | undefined): { name: string; width: string; state: string } | string {
	if (value === undefined || value.trim() === "") {
		return "has an empty surface line: write `— surface: <name> · <width> · <state>`";
	}
	const parts = value.split("·").map((part) => part.trim());
	if (parts.length !== 3 || parts.some((part) => part === "")) return CAPTION_SHAPE;
	const [name, width, state] = parts as [string, string, string];
	if (!WIDTH.test(width)) {
		return "has a surface width no reader can read: write the width as a number, e.g. `390` or `768px`";
	}
	return { name, width, state };
}

/** How many change marks and stand marks a drawing carries, each a standalone token. */
function countMarks(body: readonly string[]): { changes: number; stands: number } {
	let changes = 0;
	let stands = 0;
	for (const line of body) {
		for (const match of line.matchAll(/(^|\s)([+~=−])(?=\s|$)/g)) {
			if (match[2] === "=") stands += 1;
			else changes += 1;
		}
	}
	return { changes, stands };
}

/**
 * Every surface block in a Context body, with the structural problems a writer must fix.
 *
 * A marker must be followed by one `wireframe` or `text` fence directly under it (blank lines
 * allowed), and that fence must close; a marker in a fence is drawing, not a new block. A caption
 * reads `name · width · state` and its width is a number, optionally with `px` or a viewport pair.
 */
export function surfaceBlocks(context: string): SurfaceScan {
	const lines = context.split("\n");
	const { fences, inside } = fencesOf(lines);
	const surfaces: PlanSurface[] = [];
	const problems: SurfaceProblem[] = [];
	for (let at = 0; at < lines.length; at += 1) {
		if (inside[at] === true) continue;
		const line = lines[at] ?? "";
		const attribute = lineAttributeOf(line.trim());
		if (attribute?.key !== "surface" || attribute.text !== "") continue;
		const saw = line.trim();
		const caption = captionOf(attribute.value);
		if (typeof caption === "string") {
			problems.push({ line: at, words: caption, saw });
			continue;
		}
		let next = at + 1;
		while (next < lines.length && (lines[next] ?? "").trim() === "") next += 1;
		const fence = fences.find((candidate) => candidate.start === next);
		if (fence === undefined) {
			problems.push({
				line: at,
				words:
					"has a surface line with no sketch: put one ```wireframe or ```text fence directly under `— surface: <name> · <width> · <state>`",
				saw,
			});
			continue;
		}
		const kind = (fence.info.split(/\s+/)[0] ?? "").toLowerCase();
		if (!SURFACE_KINDS.includes(kind)) {
			problems.push({
				line: fence.start,
				words: "is a fence with no surface kind: a `— surface:` sketch opens ```wireframe or ```text",
				saw: (lines[fence.start] ?? "").trim(),
			});
			continue;
		}
		if (!fence.closed) {
			problems.push({
				line: fence.start,
				words: "opens a sketch fence it never closes: end the sketch with the same fence marker",
				saw: (lines[fence.start] ?? "").trim(),
			});
			continue;
		}
		const marks = countMarks(fence.body);
		surfaces.push({
			...caption,
			medium: kind as "wireframe" | "text",
			changes: marks.changes,
			stands: marks.stands,
			label: `${caption.name} · ${caption.width} · ${caption.state}`,
			line: at,
		});
		at = fence.end;
	}
	return { surfaces, problems };
}

/** A text normalized for the light surface/claim match: case and punctuation do not separate them. */
function normalized(text: string): string {
	return text
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

/**
 * The review's soft checks: a sketch that marks nothing, and a sketch no claim names.
 *
 * Advisory rather than refused: a drawing is prose a person judges, and a surface named in a claim's
 * words or its `— judged:` reason is enough for the match. The words point at what to add, never at
 * a verdict.
 */
export function surfaceAdvisories(surfaces: readonly PlanSurface[], claims: readonly string[]): SurfaceProblem[] {
	const haystack = claims.map(normalized);
	const problems: SurfaceProblem[] = [];
	for (const surface of surfaces) {
		if (surface.changes === 0 && surface.stands === 0) {
			problems.push({
				line: surface.line,
				words: `surface \`${surface.label}\` draws no \`+\`, \`~\`, \`=\` or \`−\` mark — mark what changes and what stands`,
			});
		}
		const name = normalized(surface.name);
		if (name !== "" && !haystack.some((claim) => claim.includes(name))) {
			problems.push({
				line: surface.line,
				words: `surface \`${surface.label}\` has no \`## Verification\` claim naming it — write what changes and what stands as a claim`,
			});
		}
	}
	return problems;
}

/** The one line the review's SURFACES group shows for a sketch, with its mark counts when any. */
export function surfaceRow(surface: PlanSurface): string {
	const parts = [
		surface.changes > 0 ? `${surface.changes} change${surface.changes === 1 ? "" : "s"}` : "",
		surface.stands > 0 ? `${surface.stands} stand${surface.stands === 1 ? "" : "s"}` : "",
	].filter((part) => part !== "");
	return parts.length === 0 ? surface.label : `${surface.label} — ${parts.join(" · ")}`;
}
