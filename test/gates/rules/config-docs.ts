/**
 * Contract guard for the key half of `docs/configuration.md`.
 *
 * The key list replaced `assets/bytefly.schema.json`, so it is now the list a hand edit is checked
 * against, and it lives on the how-to page rather than beside it. This law pins every
 * section to the defaults its loader exports: a documented key must exist in the defaults, a default
 * key must be documented, and a scalar or empty-container default must match the JSON literal in the
 * table.
 *
 * A default that is a non-empty object or array (`price.rates`, `price.peak.windows`,
 * `web-access.search`) is described in prose under its table and is not compared here, and
 * `NO_DEFAULT` lists the documented keys that deliberately have no default.
 */

import { DEFAULT_REVIEW_CONFIG } from "@gavin-hu/pi-bytefly-code/extensions/codebase/config/review.ts";
import { DEFAULT_CHROME_CONFIG } from "@gavin-hu/pi-bytefly/extensions/bytefly/chrome.ts";
import { DEFAULT_BYTEFLY_CONFIG } from "@gavin-hu/pi-bytefly/extensions/bytefly/footer/price/config.ts";
import { DEFAULT_NOTIFY_CONFIG } from "@gavin-hu/pi-bytefly/extensions/bytefly/notify/config.ts";
import { DEFAULT_CONFIG as DEFAULT_FILE_BROWSE_CONFIG } from "@gavin-hu/pi-bytefly-code/extensions/codebase/config/browse.ts";
import { DEFAULT_CONFIG as DEFAULT_FILE_READ_CONFIG } from "@gavin-hu/pi-bytefly/extensions/file-read/config.ts";
import { DEFAULT_CONFIG as DEFAULT_JOB_CONFIG } from "@gavin-hu/pi-bytefly/extensions/job/config.ts";
import { DEFAULT_CONFIG as DEFAULT_WATCH_CONFIG } from "@gavin-hu/pi-bytefly/extensions/job/watch/config.ts";
import { DEFAULT_MEMORY_CONFIG } from "@gavin-hu/pi-bytefly/extensions/memory/config.ts";
import { DEFAULT_SESSION_BUS_CONFIG } from "@gavin-hu/pi-bytefly-team/extensions/team/mail/open.ts";
import { DEFAULT_PLAN_CONFIG } from "@gavin-hu/pi-bytefly/extensions/plan/config.ts";
import { DEFAULT_CONFIG as DEFAULT_REWIND_CONFIG } from "@gavin-hu/pi-bytefly/extensions/git/rewind/config/config.ts";
import { DEFAULT_SUBAGENT_CONFIG } from "@gavin-hu/pi-bytefly/extensions/subagent/config.ts";
import { DEFAULT_TODO_CONFIG } from "@gavin-hu/pi-bytefly/extensions/todo/config.ts";
import { DEFAULT_FETCH_CONFIG } from "@gavin-hu/pi-bytefly/extensions/web-access/fetch/config.ts";
import { DEFAULT_SEARCH_CONFIG } from "@gavin-hu/pi-bytefly/extensions/web-access/search/config.ts";
import { DEFAULT_CONFIG as DEFAULT_WECHAT_CONFIG } from "@gavin-hu/pi-bytefly-wechat/extensions/wechat/config.ts";
import { DEFAULT_CONFIG as DEFAULT_WORKTREE_CONFIG } from "@gavin-hu/pi-bytefly/extensions/git/worktree/config.ts";
import {
	DEFAULT_AUTHORITY,
	DEFAULT_TEAM_CONFIG,
	DEFAULT_WAIVER,
	DEFAULT_WIP,
} from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";
import { DEFAULT_SERVE_CONFIG } from "@gavin-hu/pi-bytefly/lib/host/serve-config.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The page this law reads. */
const REFERENCE = "docs/configuration.md";

/** A documented key whose loader has no default. */
const NO_DEFAULT = new Set(["pollHoldMs", "gate"]);

/** One section's defaults, optionally split into named sub-sections. */
type SectionDefaults = unknown | ReadonlyArray<{ prefix: string; defaults: unknown }>;

/** Every section the reference documents, and the defaults that describe it. */
const SECTIONS: Readonly<Record<string, SectionDefaults>> = {
	// The lane limits are the board's; the pen's three rules are its own section's, because a pen is
	// not a lane.
	board: { wip: DEFAULT_WIP },
	pen: { who: DEFAULT_AUTHORITY, waiver: DEFAULT_WAIVER },
	team: DEFAULT_TEAM_CONFIG,
	price: DEFAULT_BYTEFLY_CONFIG,
	notify: DEFAULT_NOTIFY_CONFIG,
	chrome: DEFAULT_CHROME_CONFIG,
	"file-read": DEFAULT_FILE_READ_CONFIG,
	// Two blocks, one section: the tree's caps and what a review reads.
	codebase: [
		{ prefix: "browse", defaults: DEFAULT_FILE_BROWSE_CONFIG },
		{ prefix: "review", defaults: DEFAULT_REVIEW_CONFIG },
	],
	serve: DEFAULT_SERVE_CONFIG,
	"session-bus": DEFAULT_SESSION_BUS_CONFIG,
	job: DEFAULT_JOB_CONFIG,
	watch: DEFAULT_WATCH_CONFIG,
	memory: DEFAULT_MEMORY_CONFIG,
	plan: DEFAULT_PLAN_CONFIG,
	rewind: DEFAULT_REWIND_CONFIG,
	subagent: DEFAULT_SUBAGENT_CONFIG,
	todo: DEFAULT_TODO_CONFIG,
	// Two loaders, one section: the document nests `search` and `fetch`.
	"web-access": [
		{ prefix: "search", defaults: DEFAULT_SEARCH_CONFIG },
		{ prefix: "fetch", defaults: DEFAULT_FETCH_CONFIG },
	],
	wechat: DEFAULT_WECHAT_CONFIG,
	worktree: DEFAULT_WORKTREE_CONFIG,
};

/** A plain object that is not an array. */
function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}

/**
 * Dotted key paths a config object accepts, with their values. Recurses into nested objects, and
 * stops at an array or an empty container (one row for the parent) or at a map keyed by free-form
 * names such as `price.rates` (also one row, with its child shape in prose).
 */
function keyPaths(value: unknown, prefix = ""): Array<[path: string, value: unknown]> {
	if (!isRecord(value)) return [[prefix, value]];
	const entries = Object.entries(value);
	if (entries.length === 0) return [[prefix, value]];
	// A nested all-record object is a free-form map such as `price.rates`; the root is the section
	// itself, so its objects are nested keys, not map values.
	if (prefix !== "" && entries.every(([, entry]) => isRecord(entry))) return [[prefix, value]];
	return entries.flatMap(([key, entry]) => keyPaths(entry, prefix ? `${prefix}.${key}` : key));
}

/** `JSON.parse` that reports prose as `undefined` instead of throwing. */
function safeParse(raw: string): unknown {
	try {
		return JSON.parse(raw);
	} catch {
		return undefined;
	}
}

/** Whether a documented default is worth comparing: primitives and empty containers. */
function isComparable(value: unknown): boolean {
	if (Array.isArray(value)) return value.length === 0;
	if (isRecord(value)) return Object.keys(value).length === 0;
	return true;
}

/** The `[path, value]` pairs one section's defaults expand to. */
function defaultsOf(section: string): Array<[path: string, value: unknown]> {
	const value = SECTIONS[section];
	const parts = Array.isArray(value) ? value : [{ prefix: "", defaults: value }];
	return parts.flatMap((part) => keyPaths(part.defaults, part.prefix));
}

/** Every documented key path of one section, with its default cell. */
function documentedRows(reference: string, section: string): Map<string, unknown> {
	const lines = reference.split("\n");
	const start = lines.findIndex((line) => line.startsWith(`## \`${section}\``));
	const rows = new Map<string, unknown>();
	if (start === -1) return rows;
	for (const line of lines.slice(start + 1)) {
		if (line.startsWith("## ")) break;
		if (!line.startsWith("|")) continue;
		const cells = line.split("|");
		const key = /^`([^`]+)`$/.exec(cells[1]?.trim() ?? "")?.[1];
		if (key === undefined) continue;
		const raw = /^`(.*)`$/.exec(cells[3]?.trim() ?? "")?.[1];
		rows.set(key, raw === undefined ? undefined : safeParse(raw));
	}
	return rows;
}

/** The section names a `## Section index` table lists, split out of its cells. */
function indexedSections(reference: string): string[] {
	const lines = reference.split("\n");
	const start = lines.findIndex((line) => line.startsWith("## Section index"));
	if (start === -1) return [];
	const sections: string[] = [];
	for (const line of lines.slice(start + 1)) {
		if (line.startsWith("## ")) break;
		if (!line.startsWith("|")) continue;
		const cell = line.split("|")[2];
		if (cell === undefined) continue;
		for (const name of cell.split(",")) {
			const cleaned = name.trim().replaceAll("`", "");
			// Skip the header cell and the `|---|---|` separator row.
			if (/^[a-z][a-z0-9-]*$/.test(cleaned) && cleaned !== "section") sections.push(cleaned);
		}
	}
	return sections;
}

export const configDocs: Law = {
	id: "config-docs",
	why: "the configuration reference documents every key its loaders read, states every comparable default, and lists every section",
	check(tree: Tree): string[] {
		const reference = tree.text(REFERENCE) ?? "";
		const problems: string[] = [];
		const headings = reference
			.split("\n")
			.filter((line) => line.startsWith("## "))
			.map((line) => line.slice(3).trim());
		const sections = headings.filter((heading) => heading !== "Contents" && heading !== "Section index");
		if (sections.length === 0) problems.push(`${REFERENCE}: the reference has no sections`);
		const unlinked = sections.filter((heading) => !reference.includes(`[${heading}](`));
		if (unlinked.length > 0)
			problems.push(`${REFERENCE}: add a contents link for every section (${unlinked.join(", ")})`);

		const documented = reference
			.split("\n")
			.filter((line) => line.startsWith("## `"))
			.map((line) => /^## `([^`]+)`/.exec(line)?.[1] ?? "")
			.filter(Boolean);
		const indexed = indexedSections(reference);
		const undeclaredSections = documented.filter((name) => !indexed.includes(name));
		const unindexed = indexed.filter((name) => !documented.includes(name));
		if (undeclaredSections.length > 0 || unindexed.length > 0) {
			problems.push(
				`${REFERENCE}: the index and the sections disagree (${[...undeclaredSections, ...unindexed].join(", ")})`,
			);
		}
		const undescribed = documented.filter((name) => SECTIONS[name] === undefined);
		const unwritten = Object.keys(SECTIONS).filter((name) => !documented.includes(name));
		if (undescribed.length > 0) problems.push(`${REFERENCE}: a section no loader declares (${undescribed.join(", ")})`);
		if (unwritten.length > 0) problems.push(`${REFERENCE}: a loader with no section (${unwritten.join(", ")})`);

		for (const section of Object.keys(SECTIONS)) {
			const rows = documentedRows(reference, section);
			const pairs = defaultsOf(section);
			const undocumented = pairs.map(([path]) => path).filter((path) => !rows.has(path));
			const undeclared = [...rows.keys()].filter(
				(key) => !pairs.some(([path]) => path === key) && !NO_DEFAULT.has(key),
			);
			if (undocumented.length > 0)
				problems.push(`${section}: a key the loader reads and the page does not (${undocumented.join(", ")})`);
			if (undeclared.length > 0)
				problems.push(`${section}: a documented key no loader reads (${undeclared.join(", ")})`);
			for (const [path, value] of pairs) {
				if (!isComparable(value)) continue;
				const stated = rows.get(path);
				// Deep, not identity: an empty array is the same default however many times it is built.
				if (JSON.stringify(stated) !== JSON.stringify(value)) {
					problems.push(
						`${section}.${path}: the page states ${JSON.stringify(stated)}, the loader ships ${JSON.stringify(value)}`,
					);
				}
			}
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// One key the page documents that no loader reads, under the board section's table.
		const reference = tree.text(REFERENCE) ?? "";
		const row = "| `noSuchKey` | a key no loader reads | `1` | no |\n";
		const at = reference.indexOf("## `board`");
		// Inside that section, not before it: the law reads a section's rows only up to the next heading.
		const end = at === -1 ? -1 : reference.indexOf("\n", at);
		const insert =
			end === -1 ? `${reference}\n${row}` : `${reference.slice(0, end + 1)}${row}${reference.slice(end + 1)}`;
		return withFiles(tree, { [REFERENCE]: insert });
	},
};
