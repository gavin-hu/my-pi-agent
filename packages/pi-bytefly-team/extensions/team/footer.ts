/**
 * The team pack's footer contribution: this session's teammate name and waiting-mail count.
 *
 * Base's footer knows neither the roster nor the mailbox: it collects this contribution over the
 * neutral footer contract and paints the two cells at their slots. The reads live here — the
 * membership rule `lib/record/session/membership.ts` states, the row's recorded name with the
 * configured `team.names` fallback, and a count of the inbox's files that never consumes mail — and
 * the modules behind them load with `import()` on the first refresh, so a session that never draws
 * the footer pays nothing for them.
 *
 * The door that changes the row (join, leave, peer offer) emits the neutral refresh signal instead of
 * naming a cell; the bar asks this contribution to read again, and repaints only when its held name
 * or count moved. A read that fails keeps the last value, as the bar's own contract asks.
 */

import { type ExtensionAPI, type ExtensionContext, getAgentDir, type Theme } from "@earendil-works/pi-coding-agent";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import {
	FOOTER_LADDER,
	type FooterCell,
	type FooterContribution,
	type FooterSegment,
	registerFooterContribution,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/footer-slot.ts";
import { GLYPHS, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { separatorInk } from "@gavin-hu/pi-bytefly/lib/surface/tui/rows.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";

/**
 * The session's teammate: its mark (the state) and its exact name (the identity).
 *
 * Three facts, one cell, and each wears the ink it means: `⚑` says this session holds the board's seat
 * and wears `accent` — a place the session chose — while the name wears `meta` like every other place
 * on the row. A session on the team but not in the seat opens with `⋈`, the vocabulary's join mark, so
 * the mark itself states which of the two it is and no noun has to. The word `team` is gone: five
 * columns saying what the mark now says.
 *
 * The name is never truncated. An address a peer types is exact, and `gavin…` is an address that names
 * somebody else; when the bar cannot hold the name the cell steps to its mark, and only then leaves.
 *
 * Its cell drops at `FOOTER_LADDER.leadCell`, the rung that clears the places: the name is the one
 * thing on this bar nothing else can re-derive, but a bar too narrow to carry it is also too narrow to
 * carry a mark with no name in it.
 *
 * A session the roster does not name draws nothing at all: the seat alone would be a mark with no
 * subject, and a mark is not a cell.
 */
export function teammateSegment(
	name: string | null,
	statuses: ReadonlyMap<string, string>,
	theme: Theme,
): FooterSegment | null {
	const text = name ? sanitizeLine(name) : "";
	// No name, no cell. A session on no team has no teammate to name, and the seat alone would be a mark
	// with no subject: the bar states the seat only beside the name of the session holding it.
	if (!text) return null;
	const seat = statuses.has(STATUS_KEYS.leadMode);
	const mark = seat ? paint(theme, "accent", GLYPHS.lead) : paint(theme, "meta", GLYPHS.joined);
	return {
		id: "teammate",
		text: `${mark} ${paint(theme, "meta", text)}`,
		// It does not step to its mark: `⋈` with no name is the same mark with no subject the gate above
		// refuses, so the cell leaves whole — before the path, so the name never outlives its places.
		shifts: [],
		drop: FOOTER_LADDER.leadCell,
		separator: separatorInk(theme),
	};
}

/**
 * The mail waiting in this session's inbox: `✉ 2`.
 *
 * The one teammate fact that is a decision, and the only one drawn on the right margin with the alert
 * and the unpriced count: a person waiting on a reply is not a place and not a measurement. `wait` is
 * its own role — `mdListBullet`, a token no verdict owns — because a reply owed and a rate missing are
 * two different acts, and sharing `warn` made the bar say "something" without saying which.
 *
 * The count never leaves. A badge that dropped to a bare envelope would be a glyph a reader has to
 * count nothing against, so the badge has no drop: the number is the fact, and the cell is either there
 * or the session has no mail. Its one step is the badge's own — the space, taken with every other count
 * on the line — so mail arrives in the shape the bar draws counts in instead of the tight one
 * `✉2` that used to sit beside a spaced `✗ 1`.
 */
export function mailSegment(name: string | null, count: number, theme: Theme): FooterSegment | null {
	// Mail is a teammate fact: a session on no team has no inbox this bar should speak for, so the badge
	// asks the same question the teammate cell does rather than counting files nobody was addressed by.
	if (!name || count <= 0) return null;
	const badge = `${GLYPHS.mail} ${count}`;
	const text = paint(theme, "wait", badge);
	const tight = paint(theme, "wait", `${GLYPHS.mail}${count}`);
	return {
		id: "mail",
		text,
		shifts: [{ text: tight, rung: FOOTER_LADDER.badgeSpace, together: true }],
		drop: null,
		separator: separatorInk(theme),
	};
}

/**
 * One row's word for the chip: its recorded team name when it carries one, else the configured
 * teammate its label names — matched without case — and nothing when neither answers.
 *
 * Exported for the footer's own suite: the fallback is a rule over a row and the team's list, and
 * stating it here keeps the chip and the default `team.names` list on one reading.
 */
export async function teammateNameOf(
	row: { readonly details?: Readonly<Record<string, unknown>>; readonly label: string },
	names: readonly string[],
): Promise<string | null> {
	const [{ teammateOf }, { sameWord }] = await Promise.all([
		import("@gavin-hu/pi-bytefly/lib/record/team/teammate.ts"),
		import("@gavin-hu/pi-bytefly/lib/record/session/who.ts"),
	]);
	const named = teammateOf(row.details)?.name;
	if (named !== undefined) return named;
	return names.find((name) => sameWord(name, row.label)) ?? null;
}

/**
 * The chip's answer: `lib/record/session/membership.ts`'s, and the row's word only while it is a membership.
 *
 * One rule, asked by the bar and by `/lead` alike — which is the point: a name drawn from a record
 * whose process has ended was a chip the gate would refuse, and this reader used to take the row's
 * name alone, so the two surfaces disagreed for the life of the record. A read that does not name
 * this machine cannot vouch for any row (`recordFacts` calls every hosted one foreign), so it draws
 * nothing rather than guessing.
 *
 * The store and the settings root follow the session's current effective directory: a session that
 * enters a worktree or moves repositories reads that root's roster and `bytefly.json`, not the first
 * one it saw. A missed host identity is asked again on the next read, while a found one is held.
 */
async function createRosterReader(pi: ExtensionAPI): Promise<(ctx: ExtensionContext) => Promise<string | null>> {
	const [
		{ openTeamStore },
		{ readRoster },
		{ membershipOf },
		{ sessionIdOf },
		{ readHostIdentity },
		{ readTeamConfig },
		{ resolveEffectiveCwd },
	] = await Promise.all([
		import("@gavin-hu/pi-bytefly/lib/record/team/open.ts"),
		import("@gavin-hu/pi-bytefly/lib/record/session/roster-read.ts"),
		import("@gavin-hu/pi-bytefly/lib/record/session/membership.ts"),
		import("@gavin-hu/pi-bytefly/lib/record/session/self.ts"),
		import("@gavin-hu/pi-bytefly/lib/record/session/hosts.ts"),
		import("@gavin-hu/pi-bytefly/lib/record/board/settings.ts"),
		import("@gavin-hu/pi-bytefly/lib/host/env.ts"),
	]);
	const agentDir = getAgentDir();
	/** The store and settings root one effective directory resolves to, keyed by that directory. */
	const roots = new Map<string, Promise<{ dir: string; settingsRoot: string }>>();
	const rootOf = (base: string): Promise<{ dir: string; settingsRoot: string }> => {
		const cached = roots.get(base);
		if (cached !== undefined) return cached;
		const pending = openTeamStore(pi, base, agentDir)
			.then((located) => ({
				dir: located.dir,
				settingsRoot: located.repo.settingsRoot ?? located.repo.root,
			}))
			.catch((error: unknown) => {
				roots.delete(base);
				throw error;
			});
		roots.set(base, pending);
		return pending;
	};
	// This machine's identity: a miss on a fresh agent dir is asked again on the next read, while a
	// found identity is held, as `member/window.ts` and `card/session.ts` settle it.
	let host: Promise<string | undefined> | undefined;
	const hostId = async (): Promise<string | undefined> => {
		const found = await (host ??= readHostIdentity(agentDir).then((identity) => identity?.id));
		if (found === undefined) host = undefined;
		return found;
	};
	return async (ctx) => {
		const id = sessionIdOf(ctx);
		if (id === undefined) return null;
		const base = resolveEffectiveCwd(ctx.cwd);
		const [located, machine] = await Promise.all([rootOf(base), hostId()]);
		const rows = await readRoster(located.dir, { host: machine });
		const membership = membershipOf(rows, { id, pid: process.pid }, Date.now());
		if (membership.kind !== "member") return null;
		const { names } = readTeamConfig(located.settingsRoot, { agentDir });
		return teammateNameOf(membership.row, names);
	};
}

/** The name this session's row carries, loaded on the first read; a failed load is asked again. */
function rosterName(pi: ExtensionAPI): (ctx: ExtensionContext) => Promise<string | null> {
	const reader = lazy(() => createRosterReader(pi));
	return async (ctx) => (await reader.get())(ctx);
}

/**
 * How many messages this session's inbox holds, read from the bus's own layout.
 *
 * A `readdir` on the roster tick, never on a frame — and never a take: the mail module's own rule is
 * that waiting is a read, so a bar that counted by consuming would eat the mail it described. The
 * modules arrive by `import()`, and a directory no bus ever wrote simply has no files.
 */
function inboxCounter(pi: ExtensionAPI): (ctx: ExtensionContext) => Promise<number> {
	const modules = lazy(() =>
		Promise.all([
			import("@gavin-hu/pi-bytefly/lib/record/team/open.ts"),
			import("@gavin-hu/pi-bytefly/lib/record/session/self.ts"),
			import("@gavin-hu/pi-bytefly/lib/record/session/layout.ts"),
			import("@gavin-hu/pi-bytefly/lib/record/session/mail.ts"),
		]),
	);
	return async (ctx) => {
		const [store, self, layout, mail] = await modules.get();
		const id = self.sessionIdOf(ctx);
		if (id === undefined) return 0;
		const dir = (await store.openTeamStore(pi, ctx.cwd, getAgentDir())).dir;
		return (await mail.listMessages(layout.busPaths(dir).inboxOf(id))).length;
	};
}

/** Test seams: the two held reads of the team's footer cells. */
export interface TeamFooterDeps {
	/** The team word for this session; absent reads the roster's membership row. */
	readName?: (ctx: ExtensionContext) => Promise<string | null>;
	/** How much mail waits for this session; absent counts the bus's own inbox. */
	readMail?: (ctx: ExtensionContext) => Promise<number>;
}

/** Build the team pack's footer contribution: the teammate cell and the mail badge. */
export function createTeamFooter(
	pi: ExtensionAPI,
	deps: TeamFooterDeps = {},
): FooterContribution & { refresh(ctx: ExtensionContext): Promise<boolean>; reset(): void } {
	const readName = deps.readName ?? rosterName(pi);
	const readMail = deps.readMail ?? inboxCounter(pi);
	/** The name the bar draws: the last read, because a render cannot wait on a file. */
	let ownName: string | null | undefined;
	/** The count for the render: the last read's answer, and never a read. */
	let waiting: number | undefined;
	return {
		id: "team",
		async refresh(ctx) {
			const [name, mail] = await Promise.allSettled([
				Promise.resolve().then(() => readName(ctx)),
				Promise.resolve().then(() => readMail(ctx)),
			]);
			let changed = false;
			if (name.status === "fulfilled" && name.value !== ownName) {
				ownName = name.value;
				changed = true;
			}
			if (mail.status === "fulfilled" && mail.value !== waiting) {
				waiting = mail.value;
				changed = true;
			}
			return changed;
		},
		reset() {
			ownName = undefined;
			waiting = undefined;
		},
		cells({ theme, statuses }): readonly FooterCell[] {
			const name = ownName ?? null;
			const count = waiting ?? 0;
			return [
				{
					slot: { line: 1, zone: "left", before: "cwd" },
					segment: teammateSegment(name, statuses, theme),
					order: 0,
				},
				{
					slot: { line: 1, zone: "right", after: "alert" },
					segment: mailSegment(name, count, theme),
					order: 0,
				},
			];
		},
	};
}

/** Register the team pack's footer contribution over the neutral contract; returns the unsubscribe. */
export function registerTeamFooter(pi: ExtensionAPI, deps: TeamFooterDeps = {}): () => void {
	return registerFooterContribution(pi, createTeamFooter(pi, deps));
}
