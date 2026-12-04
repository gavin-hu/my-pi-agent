/**
 * Memory health: what the two stores hold, and whether recall is already
 * dropping notes (pure).
 *
 * The report answers the questions a user cannot see from the notes alone: how
 * many notes and bytes each store carries, how much of the `maxInjectBytes`
 * budget the injection uses, what the cap hid, which statuses are past their
 * expiry, and which notes the conservative `duplicateKey` already considers the
 * same fact. It never changes anything — consolidation is `m` in the picker or a
 * `key` that makes a note the live value of a belief, and pruning is
 * `/memory prune`.
 *
 * Byte counts are the store file's size on disk (what a user can reason about
 * and compare with the cap), plus the injected body's size; both are exact UTF-8
 * bytes, not a rounded display.
 */

import { clip } from "../../lib/tui/fit.ts";
import type { MemoryConfig } from "./config.ts";
import { bytes, groupDigits, injectionPlan, noteProblemDetail, type MemoryEntries } from "./format.ts";
import { ageOf, duplicateKey, kindOf, type NoteProblem } from "./record.ts";
import { MAX_ENTRY_CHARS } from "./schema.ts";
import { type MemoryPaths, MAX_STORE_BYTES } from "./store.ts";
import { MEMORY_KINDS, MEMORY_SCOPES, noteLabel, type MemoryKind, type MemoryNote, type MemoryScope } from "./types.ts";

/** Longest note text a duplicate line shows. */
const PAIR_NOTE_WIDTH = 60;
/** Label column for the report's rows. */
const LABEL_COLUMN = 11;

/** One store's counts and the file they came from. */
export interface ScopeHealth {
	notes: number;
	bytes?: number;
	path: string;
}

/** Two notes the store's comparison key already treats as one fact. */
export interface DuplicatePair {
	scope: MemoryScope;
	kept: string;
	duplicate: string;
}

export interface MemoryHealth {
	trusted: boolean;
	inject: boolean;
	cap: number;
	project: ScopeHealth;
	global: ScopeHealth;
	/** What recall would emit, and what it would leave out. */
	injection?: {
		bytes: number;
		omitted: Record<MemoryScope, number>;
		expired: Record<MemoryScope, number>;
		overBudget: boolean;
	};
	/** How many notes each kind holds, across both stores. */
	kinds: Record<MemoryKind, number>;
	/** How many notes are the live value of a key. */
	keys: number;
	/** The oldest policy, which is the note a store must never lose. */
	oldestPolicy?: { text: string; age?: string };
	/** Statuses past their expiry: still stored, no longer recalled. */
	expired: number;
	authors: AuthorCount[];
	problems: Record<MemoryScope, NoteProblem[]>;
	stamp?: string;
	duplicates: DuplicatePair[];
}

export interface HealthInput {
	entries: MemoryEntries;
	sizes: Record<MemoryScope, number | undefined>;
	paths: MemoryPaths;
	trusted: boolean;
	config: MemoryConfig;
	/** The moment ages and expiries are read against. */
	now: number;
	problems?: Record<MemoryScope, NoteProblem[]>;
	stamp?: string;
}

export const UNATTRIBUTED = "unattributed";

export interface AuthorCount {
	by: string;
	notes: number;
}

/** The authors of a store, most first, or what an empty one says. */
export function authorCounts(entries: MemoryEntries): AuthorCount[] {
	const counts = new Map<string, number>();
	for (const note of [...entries.project, ...entries.global]) {
		const by = note.by ?? UNATTRIBUTED;
		counts.set(by, (counts.get(by) ?? 0) + 1);
	}
	return [...counts.entries()]
		.map(([by, notes]) => ({ by, notes }))
		.sort((a, b) => {
			if (a.by === UNATTRIBUTED) return 1;
			if (b.by === UNATTRIBUTED) return -1;
			return b.notes - a.notes || a.by.localeCompare(b.by);
		});
}

/** Every near-duplicate pair, computed with the store's own comparison key. */
export function duplicatePairs(entries: MemoryEntries): DuplicatePair[] {
	const pairs: DuplicatePair[] = [];
	for (const scope of MEMORY_SCOPES) {
		const kept = new Map<string, MemoryNote>();
		for (const note of entries[scope]) {
			const key = duplicateKey(note.text);
			const first = kept.get(key);
			if (first === undefined) {
				kept.set(key, note);
				continue;
			}
			pairs.push({ scope, kept: noteLabel(first), duplicate: noteLabel(note) });
		}
	}
	return pairs;
}

/** How many notes hold each kind, and how many name a key at all. */
function kindCounts(entries: MemoryEntries): { kinds: Record<MemoryKind, number>; keys: number } {
	const kinds: Record<MemoryKind, number> = { policy: 0, fact: 0, status: 0 };
	let keys = 0;
	for (const note of [...entries.project, ...entries.global]) {
		kinds[kindOf(note)] += 1;
		if (note.key !== undefined) keys += 1;
	}
	return { kinds, keys };
}

/** The policy a store has held longest: the note whose loss would hurt most. */
function oldestPolicy(entries: MemoryEntries, now: number): { text: string; age?: string } | undefined {
	const policies = [...entries.project, ...entries.global].filter((note) => kindOf(note) === "policy");
	const dated = policies
		.filter((note) => note.at !== undefined)
		.sort((a, b) => Date.parse(a.at ?? "") - Date.parse(b.at ?? ""));
	const first = dated[0] ?? policies[0];
	if (first === undefined) return undefined;
	const age = ageOf(first, now);
	return age === undefined ? { text: first.text } : { text: first.text, age };
}

export function memoryHealth({
	entries,
	sizes,
	paths,
	trusted,
	config,
	now,
	problems,
	stamp,
}: HealthInput): MemoryHealth {
	const scope = (name: MemoryScope): ScopeHealth => {
		const found: ScopeHealth = { notes: entries[name].length, path: paths[name] };
		const size = sizes[name];
		if (size !== undefined) found.bytes = size;
		return found;
	};
	const counts = kindCounts(entries);
	const found: MemoryHealth = {
		trusted,
		inject: config.inject,
		cap: config.maxInjectBytes,
		project: scope("project"),
		global: scope("global"),
		kinds: counts.kinds,
		keys: counts.keys,
		expired: expiredCount(entries, now),
		authors: authorCounts(entries),
		problems: problems ?? { project: [], global: [] },
		duplicates: duplicatePairs(entries),
	};
	if (config.inject) {
		const plan = injectionPlan(entries, { maxBytes: config.maxInjectBytes, now });
		if (plan !== undefined) {
			found.injection = {
				bytes: bytes(plan.lines.join("\n")),
				omitted: plan.omitted,
				expired: plan.expired,
				overBudget: plan.overBudget,
			};
		}
	}
	const oldest = oldestPolicy(entries, now);
	if (oldest !== undefined) found.oldestPolicy = oldest;
	if (stamp !== undefined) found.stamp = stamp;
	return found;
}

/** How many statuses are past their expiry, over both stores. */
function expiredCount(entries: MemoryEntries, now: number): number {
	return [...entries.project, ...entries.global].filter((note) => {
		if (note.expires === undefined) return false;
		const end = Date.parse(note.expires);
		return Number.isFinite(end) && end <= now;
	}).length;
}

function row(label: string, text: string): string {
	return `  ${label.padEnd(LABEL_COLUMN)}${text}`;
}

function scopeText(health: MemoryHealth, name: MemoryScope): string {
	if (name === "project" && !health.trusted) return `unavailable (untrusted project) · ${health.project.path}`;
	const store = health[name];
	const parts = [`${store.notes} note${store.notes === 1 ? "" : "s"}`];
	if (store.bytes !== undefined) parts.push(`${groupDigits(store.bytes)} B`);
	if (store.bytes !== undefined && store.bytes > MAX_STORE_BYTES) parts.push(`past the ${MAX_STORE_BYTES}-byte cap`);
	parts.push(store.path);
	return parts.join(" · ");
}

function injectionText(health: MemoryHealth): string {
	if (!health.inject) return "off (memory.inject is false)";
	const injection = health.injection;
	if (injection === undefined) return "nothing to inject";
	const omitted = injection.omitted.project + injection.omitted.global;
	const expired = injection.expired.project + injection.expired.global;
	const parts = [`${groupDigits(injection.bytes)} B of ${groupDigits(health.cap)} B`];
	if (injection.overBudget) parts.push("the policy block alone is past the cap");
	else if (omitted > 0)
		parts.push(`${omitted} omitted (project ${injection.omitted.project}, global ${injection.omitted.global})`);
	else parts.push("all notes fit");
	if (expired > 0) parts.push(`${expired} expired and left out`);
	return parts.join(" · ");
}

function kindsText(health: MemoryHealth): string {
	const parts = MEMORY_KINDS.map((kind) => `${kind} ${health.kinds[kind]}`);
	if (health.keys > 0) parts.push(`${health.keys} keyed`);
	return parts.join(" · ");
}

function authorText(health: MemoryHealth): string {
	if (health.authors.length === 0) return "none";
	const text = health.authors.map((author) => `${author.by} ${author.notes}`).join(" · ");
	if (!health.authors.some((author) => author.by === UNATTRIBUTED)) return text;
	return `${text} (this pane ${health.stamp === undefined ? "mints no trailer" : `stamps as ${health.stamp}`})`;
}

function problemsText(health: MemoryHealth): string[] {
	const all = MEMORY_SCOPES.flatMap((scope) => health.problems[scope].map((problem) => ({ scope, problem })));
	if (all.length === 0) return ["none"];
	return [
		`${all.length} note${all.length === 1 ? "" : "s"} over the ${groupDigits(MAX_ENTRY_CHARS)}-character limit`,
		...all.map(({ scope, problem }) => `    ${scope} ${noteProblemDetail(problem)} · ${health[scope].path}`),
	];
}

function pairLine(pair: DuplicatePair): string {
	return `    ${pair.scope}  "${clip(pair.kept, PAIR_NOTE_WIDTH)}" ≈ "${clip(pair.duplicate, PAIR_NOTE_WIDTH)}"`;
}

function policyText(health: MemoryHealth): string {
	const oldest = health.oldestPolicy;
	if (oldest === undefined) return "none — nothing is pinned to recall";
	const age = oldest.age === undefined ? "" : ` (${oldest.age})`;
	return `"${clip(oldest.text, PAIR_NOTE_WIDTH)}"${age}`;
}

export function formatHealth(health: MemoryHealth): string {
	const lines = [
		"Memory health",
		row("project", scopeText(health, "project")),
		row("global", scopeText(health, "global")),
		row("kinds", kindsText(health)),
		row("injection", injectionText(health)),
		row("expired", health.expired === 0 ? "none" : `${health.expired} — /memory prune`),
		row("policy", policyText(health)),
		row("problems", problemsText(health)[0] ?? "none"),
		...problemsText(health).slice(1),
		row("authors", authorText(health)),
		row(
			"duplicates",
			health.duplicates.length === 0
				? "none"
				: `${health.duplicates.length} pair${health.duplicates.length === 1 ? "" : "s"} (merge with m in /memory)`,
		),
		...health.duplicates.map(pairLine),
	];
	return lines.join("\n");
}
