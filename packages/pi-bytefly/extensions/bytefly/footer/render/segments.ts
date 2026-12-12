/**
 * The individual footer segments.
 *
 * Each segment carries progressively shorter `forms` and a `weight`; the layout
 * engine advances forms and drops segments from the highest weight down, so the
 * bar degrades predictably instead of clipping arbitrary text. Colors come from
 * the design-system roles, so the bar follows the active theme.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { formatTokens, placeForms, sanitize, sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { gaugeBar } from "@gavin-hu/pi-bytefly/lib/surface/tui/gauge.ts";
import { GLYPHS, SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { chip, separatorInk } from "@gavin-hu/pi-bytefly/lib/surface/tui/rows.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { CONFIG, LADDER } from "../config.ts";
import { contextRole, formatCost, formatPercent, truncateLabel } from "./format.ts";
import { compactStatus, spacedStatus, tightenStatus } from "./status.ts";
import type { Segment, Shift, StatusSnapshot } from "../types.ts";

/**
 * The steps a cell may take, with every form that changes nothing dropped.
 *
 * A form equal to the one above it frees no column, so a rung spent on it is a pass the row pays for
 * and a place in the ladder that says nothing. Dropping it also keeps `formsOf` honest: the forms a
 * case reads are the forms the bar can draw.
 */
function steps(previous: string, forms: readonly Shift[]): Shift[] {
	const kept: Shift[] = [];
	let last = previous;
	for (const form of forms) {
		if (form.text === last) continue;
		kept.push(form);
		last = form.text;
	}
	return kept;
}

/** Tertiary text: de-emphasized meters and the breakdown beside a total. */
const faint = (theme: Theme, text: string): string => paint(theme, "faint", text);

/**
 * The label part of a themed status chip: strip its escape sequences, sanitize
 * it to one safe line, then drop the leading icon.
 */
function chipLabel(raw: string): string {
	return sanitizeLine(stripTerminalSequences(raw))
		.replace(/^\S+\s*/, "")
		.trim();
}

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
 * Its cell drops at `LADDER.teammateCell`, the rung that clears the places: the name is the one thing
 * on this bar nothing else can re-derive, but a bar too narrow to carry it is also too narrow to carry
 * a mark with no name in it.
 *
 * A session the roster does not name draws nothing at all: the seat alone would be a mark with no
 * subject, and a mark is not a cell.
 */
export function teammateSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	const name = snapshot.teammateName ? sanitizeLine(snapshot.teammateName) : "";
	// No name, no cell. A session on no team has no teammate to name, and the seat alone would be a mark
	// with no subject: the bar states the seat only beside the name of the session holding it.
	if (!name) return null;
	const seat = snapshot.statuses.has(CONFIG.seatStatusKey);
	const separator = separatorInk(theme);
	const mark = seat ? paint(theme, "accent", CONFIG.icons.leadMode) : paint(theme, "meta", GLYPHS.joined);
	return {
		id: "teammate",
		text: `${mark} ${paint(theme, "meta", name)}`,
		// It does not step to its mark: `⋈` with no name is the same mark with no subject the gate above
		// refuses, so the cell leaves whole — before the path, so the name never outlives its places.
		shifts: [],
		drop: LADDER.teammateCell,
		separator,
	};
}

/**
 * Where the session actually is: the live directory, anchored at `~` or `..`.
 *
 * The cell names `ctx.cwd`, not the repository it belongs to. A session in a worktree or a subdirectory
 * is the case this cell exists for, and the repository's own name is already the tail of the path — so
 * one fact, once, in the place a reader looks for it. The value is a field of the context rather than a
 * read, which is also why nothing here can be stale.
 *
 * The ladder is {@link placeForms}': the head is spent first and the tail last, so a narrow bar still
 * says which directory the session is in. Every form wears `meta` — the branch's own quiet ink —
 * because a place is context, not news; colour on this bar belongs to the decisions at the right
 * margin and to the model's name.
 */
export function cwdSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	const forms = placeForms(sanitizeLine(snapshot.cwd), snapshot.home).map((form) => paint(theme, "meta", form));
	const [text, ...tails] = forms;
	if (text === undefined) return null;
	// Two shortenings and no more: the head first, then the last step to the tail. A path that kept
	// stepping would hold the row's slack while a shallower chip next to it vanished.
	const [head, tail] = tails;
	const shifts: Shift[] = [];
	if (head !== undefined) shifts.push({ text: head, rung: LADDER.pathHead });
	if (tail !== undefined) shifts.push({ text: tail, rung: LADDER.pathTail });
	return { id: "cwd", text, shifts, drop: LADDER.path, separator: separatorInk(theme) };
}

export function branchSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	if (!snapshot.branch) return null;
	const separator = separatorInk(theme);
	if (snapshot.branch === CONFIG.labels.detached) {
		// A detached head tracks nothing: there is no upstream for a commit nobody is on, so the chip
		// says only that, and keeps the warning ink it always had.
		return {
			id: "branch",
			text: chip(theme, CONFIG.icons.detached, snapshot.branch, "warn"),
			shifts: [],
			// The branch leaves last of the left zone: see `LADDER.branchCell`.
			drop: LADDER.branchCell,
			separator,
		};
	}
	const head = chip(theme, CONFIG.icons.branch, snapshot.branch, "meta");
	const [text, ...counts] = [...trackingForms(theme, head, snapshot.tracking), head];
	return {
		id: "branch",
		text: text ?? head,
		// The counts give way before the chip, and the chip last of all: see the detached case above.
		shifts: counts.map((form) => ({ text: form, rung: LADDER.branchCounts })),
		drop: LADDER.branchCell,
		separator,
	};
}

/**
 * The branch's distance from its upstream, as the chip's wider forms.
 *
 * `+2 −3` is one fact about one branch, so it rides inside the chip rather than beside it: a second
 * segment would need a separator and would say where the work lands twice. Only a non-zero side is
 * printed — `+2` already says the rest — and the counts are the first rung the chip gives up, so the
 * branch outlives them at every width.
 */
function trackingForms(theme: Theme, head: string, tracking: StatusSnapshot["tracking"]): string[] {
	if (tracking === null) return [];
	const ahead = tracking.ahead > 0 ? `+${tracking.ahead}` : "";
	const behind = tracking.behind > 0 ? `−${tracking.behind}` : "";
	const sides = [ahead, behind].filter(Boolean);
	if (sides.length === 0) return [];
	// Painted on the chip's own role rather than appended raw: a count that skipped `paint` would
	// fall through to the terminal's colour and read as a fact the bar did not mean to state.
	const count = (text: string): string => paint(theme, "meta", text);
	const forms = [`${head} ${count(sides.join(" "))}`];
	if (sides.length > 1) forms.push(`${head} ${count(ahead || behind)}`);
	return forms;
}

export function worktreeSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	const raw = snapshot.statuses.get(CONFIG.worktreeStatusKey);
	if (!raw) return null;
	const icon = CONFIG.icons.worktree;
	const separator = separatorInk(theme);
	const label = chipLabel(raw);
	if (!label) {
		return {
			id: "worktree",
			text: paint(theme, "meta", icon),
			shifts: [],
			drop: LADDER.worktreeCell,
			separator,
		};
	}
	const short = truncateLabel(label, CONFIG.worktreeLabelMax);
	const forms = [chip(theme, icon, label, "meta")];
	if (short !== label) forms.push(chip(theme, icon, short, "meta"));
	forms.push(paint(theme, "meta", icon));
	const [text, ...steps] = forms;
	return {
		id: "worktree",
		text: text ?? paint(theme, "meta", icon),
		// The name is the first thing to go — the path's tail already carries it — and the glyph is the
		// floor before the cell leaves with the price and the other chips.
		shifts: steps.map((form) => ({ text: form, rung: LADDER.worktreeName })),
		drop: LADDER.worktreeCell,
		separator,
	};
}

/**
 * The session's page port, while anything is served on it.
 *
 * One server serves every page of a session, so there is one number to draw: the chip
 * the `serve` extension publishes, with the glyph alone as the form that survives a bar
 * too narrow for a port. One ink, because a cell painted in two colours reads as two things:
 * the port is a place the session is holding, like the seat's `⚑ lead`, so both halves wear
 * the accent — green stays the worktree's.
 */
export function portsSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	const published = snapshot.statuses.get(CONFIG.httpStatusKey);
	if (published === undefined) return null;
	const icon = paint(theme, "meta", CONFIG.icons.http);
	const port = chipLabel(published);
	const text = port ? `${icon} ${paint(theme, "meta", port)}` : icon;
	return {
		id: "ports",
		text,
		// The number goes, the glyph stays: a page being up is a state, and `◉` says it in one column.
		shifts: text === icon ? [] : [{ text: icon, rung: LADDER.portNumber }],
		drop: LADDER.portCell,
		separator: separatorInk(theme),
	};
}

/** Whether a status key names an alert instead of a mode. */
function isAlert(key: string): boolean {
	return CONFIG.alertStatusKeys.includes(key);
}

/**
 * The alerts: a failed job, and anything else whose chip means "this broke".
 *
 * Not droppable, because every other fact on the bar can be read again from
 * somewhere — the branch from git, the mode from the session — and a failure
 * that scrolled off the bar is a failure nobody is looking at. It gives up its
 * space and never its count: `✗ 1` becomes `✗1`, which is the badge's own step,
 * so the alert tightens with every other count on the line instead of a column
 * apart from one.
 */
export function alertSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	const alerts = [...snapshot.statuses.entries()]
		.filter(([key]) => isAlert(key))
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([, value]) => sanitize(value))
		.filter(Boolean);
	if (alerts.length === 0) return null;
	const separator = separatorInk(theme);
	const text = alerts.map((status) => spacedStatus(status)).join(separator);
	return {
		id: "alert",
		// The chip as it arrives is a count in whichever shape it was written, and the bar draws the
		// rest one: an extension that publishes `✗1` is read as `✗ 1` until the line tightens.
		text,
		// It may compact to `✗1` and never to silence: a failure that left the bar is one nobody sees.
		shifts: steps(text, [
			{
				text: alerts.map((status) => tightenStatus(status)).join(separator),
				rung: LADDER.badgeSpace,
				together: true,
			},
		]),
		drop: null,
		separator,
	};
}

/**
 * The mode: `≡ plan` while planning, `▶ auto` otherwise.
 *
 * One row states the seat and the seat only — the teammate cell, beside the name of the session that
 * holds it. The mode cell keeps the two forms that change what the session *does*, and both wear
 * `meta`: a mode is a state, not a warning, and planning is already drawn by the composer's own top
 * border in `warn`. A coloured cell here would state a second time the thing the border states once.
 *
 * The two forms are one width (six columns), which is the whole reason a mode may lead this row: the
 * gauge starts in the same column on every frame. A session with no plan chip reads `auto`, which is
 * the mode it is in.
 */
export function modeSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	const [planKey] = CONFIG.modeStatusKeys;
	if (planKey !== undefined && snapshot.statuses.has(planKey)) {
		const plan = paint(theme, "meta", `${CONFIG.icons.planMode} ${CONFIG.labels.planMode}`);
		return {
			id: "mode",
			text: plan,
			shifts: [{ text: compactStatus(plan), rung: LADDER.decisionWords }],
			drop: null,
			separator: "",
		};
	}
	const auto = paint(theme, "meta", `${CONFIG.icons.autoMode} ${CONFIG.labels.autoMode}`);
	return { id: "mode", text: auto, shifts: [], drop: null, separator: "" };
}

export function modesSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	const others = [...snapshot.statuses.entries()]
		.filter(
			([key]) =>
				!CONFIG.modeStatusKeys.includes(key as (typeof CONFIG.modeStatusKeys)[number]) &&
				key !== CONFIG.worktreeStatusKey &&
				key !== CONFIG.httpStatusKey &&
				!isAlert(key),
		)
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([, value]) => sanitize(value))
		.filter(Boolean);
	if (others.length === 0) return null;
	const full = others.map((status) => spacedStatus(status)).join(separatorInk(theme));
	// A badge keeps its count and drops its space first — the step every count on the bar takes
	// together (see `Shift.together`); an icon plus a label then gives up the label, since a status
	// can be read again from the session it came from.
	const badges = others.map((status) => tightenStatus(status)).join(separatorInk(theme));
	const icons = others.map((status) => compactStatus(status)).join(" ");
	return {
		id: "statuses",
		text: full,
		// The words go before the chips: a status can be read again from the session it came from,
		// while `⎇` is the only thing on the bar that says where the work will land.
		shifts: steps(full, [
			{ text: badges, rung: LADDER.badgeSpace, together: true },
			{ text: icons, rung: LADDER.statusesWords },
		]),
		drop: LADDER.statusesCell,
		separator: separatorInk(theme),
	};
}

/**
 * The context meter: the share of the window in use, with its gauge stepped down first.
 *
 * Two rules used to disagree here — the number must never drop, the gauge must never shrink — and the
 * first won, so ten blocks outlived `/200k`, the price and the token counts. `LADDER.gaugeBlocks` splits
 * them: the picture is the first thing the whole bar spends, and the percent is a floor that never
 * leaves.
 */
export function contextSegment(snapshot: StatusSnapshot, theme: Theme): Segment {
	const percent = snapshot.context.percent;
	const role = contextRole(percent);
	const percentText = paint(theme, role, formatPercent(percent));
	// Unknown usage draws no track, so `?` sits where the gauge would be rather
	// than a full row of empty blocks claiming a known zero.
	const widths: readonly number[] = percent === null ? [0] : CONFIG.gauge.widths;
	const forms = widths.map((blocks) =>
		blocks > 0 ? `${gaugeBar(theme, { percent, blocks, role, emptyRole: "faint" })} ${percentText}` : percentText,
	);
	// The mode leads the row, so the separator prints on every frame: the gauge's offset is the
	// mode's width, not whether one is present.
	const [text, ...pictures] = forms;
	return {
		id: "context",
		text: text ?? percentText,
		// Every block count is the same reduction: a picture of the number beside it. The percent is the
		// floor, and it never leaves.
		shifts: pictures.map((form) => ({ text: form, rung: LADDER.gaugeBlocks })),
		drop: null,
		separator: separatorInk(theme),
	};
}

export function windowSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	if (snapshot.context.contextWindow <= 0) return null;
	return {
		id: "window",
		text: faint(theme, `/${formatTokens(snapshot.context.contextWindow)}`),
		shifts: [],
		drop: LADDER.windowDenominator,
		separator: "",
	};
}

// The money family has one rule: the session total wears `meta`, every breakdown member — delegated
// spend, token directions, cache — wears `faint`. A family painted at two unmarked levels reads as
// two weights of fact, and the dimmest member here was the cache rate, which is the reason the bill
// is small.

/**
 * What the session spent, as one total.
 *
 * The figure is everything the session cost, its child runs included, so the bar's one total is the
 * same number `↳` breaks down: the session's own cost is the subtraction. The records the total
 * leaves out are `unpricedSegment`'s fact on the identity line — the count used to ride here, which
 * made a price and a warning one segment competing for the same columns, and left a session with
 * nothing priced showing a `$0.00` nobody should read as free.
 */
export function costSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	const total = snapshot.usage.cost + snapshot.delegation.usage.cost;
	if (total === 0) return null;
	return {
		id: "cost",
		text: paint(theme, "meta", formatCost(total, snapshot.currency)),
		shifts: [],
		drop: LADDER.price,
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
export function mailSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	// Mail is a teammate fact: a session on no team has no inbox this bar should speak for, so the badge
	// asks the same question the teammate cell does rather than counting files nobody was addressed by.
	if (!snapshot.teammateName || snapshot.mail <= 0) return null;
	const badge = `${GLYPHS.mail} ${snapshot.mail}`;
	const text = paint(theme, "wait", badge);
	const tight = paint(theme, "wait", tightenStatus(badge));
	return {
		id: "mail",
		text,
		shifts: steps(text, [{ text: tight, rung: LADDER.badgeSpace, together: true }]),
		drop: null,
		separator: separatorInk(theme),
	};
}

/**
 * The records nothing could price: the identity line's second decision.
 *
 * A total that leaves records out is a reading a reader cannot use, and it is a gap they act on
 * (`/bytefly prices` names each model's key) rather than a measurement — so it sits in the run that
 * starts with an alert, not inside the price. It compacts to `?3` and never leaves, because a silent
 * bar was the whole reason the count exists.
 */
export function unpricedSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	const { unpriced } = snapshot.usage;
	if (unpriced === 0) return null;
	const leftOut = unpriced === 1 ? "1 unpriced" : `${unpriced} unpriced`;
	return {
		id: "unpriced",
		text: paint(theme, "warn", leftOut),
		// The words go before the count: `?3` is the reading a reader acts on.
		shifts: [{ text: paint(theme, "warn", `${GLYPHS.unknown}${unpriced}`), rung: LADDER.decisionWords }],
		drop: null,
		separator: separatorInk(theme),
	};
}

/**
 * Child-run spend, next to the session's own cost and never inside it: a
 * subagent runs in its own process, so its tokens are not the session's. The
 * roll-up covers the ledger's retained window (the last 500 runs).
 *
 * `↳ 4` is the same badge as `✉ 1` and `✗ 1`: glyph, one space, the count, and the space gone when the
 * line tightens (`↳4`). A price keeps its space (`↳ $0.008`) because it carries a currency of its own,
 * and a measurement that names its unit binds tight always (`↑42k`, `R96k`) — a quantity is not a count
 * of things, and those two rules do not meet on this line.
 */
export function delegationSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	const { runs, usage } = snapshot.delegation;
	if (runs === 0) return null;
	const icon = CONFIG.icons.delegation;
	const cost = formatCost(usage.cost, snapshot.currency);
	// Detailed first, and the space on the count goes with the price: the run count survives longer than
	// the price, because "some delegation happened" is the part a narrow bar can still say. One ink: the
	// total is the family's brightest member, and this is the subtraction beside it.
	const shifts: Shift[] = [
		{ text: faint(theme, `${icon}${runs}${SEPARATORS.item}${cost}`), rung: LADDER.badgeSpace, together: true },
		{ text: faint(theme, `${icon} ${cost}`), rung: LADDER.delegationDetail },
		{ text: faint(theme, `${icon}${runs}`), rung: LADDER.delegationDetail },
		{ text: faint(theme, icon), rung: LADDER.delegationDetail },
	];
	const text = faint(theme, `${icon} ${runs}${SEPARATORS.item}${cost}`);
	return {
		id: "delegation",
		text,
		// Four steps down to the glyph, then the breakdown leaves with the other measurements.
		shifts: steps(text, shifts),
		drop: LADDER.delegationCell,
		separator: separatorInk(theme),
	};
}

export function tokensSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	const { input, output } = snapshot.usage;
	if (input === 0 && output === 0) return null;
	const parts: string[] = [];
	if (input > 0) parts.push(`${GLYPHS.update}${formatTokens(input)}`);
	if (output > 0) parts.push(`${GLYPHS.hintDown}${formatTokens(output)}`);
	return {
		id: "tokens",
		text: faint(theme, parts.join(" ")),
		shifts: [],
		// The directions leave before the price: a total is a budget, its split is a reading.
		drop: LADDER.tokenDirections,
		separator: separatorInk(theme),
	};
}

export function cacheSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	const { cacheRead, cacheWrite } = snapshot.usage;
	const cached = cacheRead > 0 || cacheWrite > 0;
	const parts: string[] = [];
	if (cacheRead > 0) parts.push(`R${formatTokens(cacheRead)}`);
	if (cacheWrite > 0) parts.push(`W${formatTokens(cacheWrite)}`);
	// A hit rate is meaningful only once something was actually cached; an
	// assistant turn with no cache reports `0`, which would otherwise render a
	// lone `CH 0%` (the built-in footer guards this the same way).
	if (cached && snapshot.cacheHitRate !== null) parts.push(`CH ${Math.round(snapshot.cacheHitRate)}%`);
	if (parts.length === 0) return null;
	return {
		id: "cache",
		text: faint(theme, parts.join(" ")),
		shifts: [],
		// The least actionable reading on the row: it is the first *number* to go.
		drop: LADDER.cacheRate,
		separator: separatorInk(theme),
	};
}

export function modelSegment(snapshot: StatusSnapshot, theme: Theme): Segment {
	const model = snapshot.model;
	if (!model) {
		// No model selected: a muted note, not an accent-colored pseudo-model.
		return {
			id: "model",
			text: paint(theme, "meta", CONFIG.labels.noModel),
			shifts: [],
			drop: null,
			separator: "",
		};
	}
	// Only several providers make the name ambiguous, and an id that already carries
	// its provider (`deepseek/deepseek-v4-pro`) would only say it twice.
	const qualify = snapshot.providerCount > 1 && !model.id.toLowerCase().startsWith(model.provider.toLowerCase());
	const provider = qualify ? `(${model.provider}) ` : "";
	return {
		id: "model",
		text: paint(theme, "accent", `${provider}${model.id}`),
		// The provider goes, the model stays: the model is the biggest lever a session has.
		shifts: provider === "" ? [] : [{ text: paint(theme, "accent", model.id), rung: LADDER.decisionWords }],
		drop: null,
		separator: "",
	};
}

export function thinkingSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	if (!snapshot.model?.reasoning) return null;
	const level = snapshot.thinkingLevel ?? "off";
	// A setting beside the model's name, not a scale: the word is the fact, and `faint` is what a
	// subordinate word wears. Seven theme tokens bought nothing a reader could act on.
	return {
		id: "thinking",
		text: paint(theme, "faint", level),
		shifts: [],
		drop: LADDER.thinking,
		separator: separatorInk(theme),
	};
}
