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
import { formatTokens, sanitize, sanitizeLine } from "../../../../lib/kernel/core/text.ts";
import { gaugeBar } from "../../../../lib/surface/tui/gauge.ts";
import { GLYPHS } from "../../../../lib/surface/tui/glyphs.ts";
import { chip, separatorInk } from "../../../../lib/surface/tui/rows.ts";
import { paint } from "../../../../lib/surface/tui/tokens.ts";
import { CONFIG } from "../config.ts";
import { contextRole, formatCost, formatCwd, formatPercent, thinkingColor, truncateLabel } from "./format.ts";
import { compactStatus } from "./status.ts";
import type { Segment, StatusSnapshot } from "../types.ts";

/** Tertiary text: paths and de-emphasized meters. */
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

export function pwdSegment(snapshot: StatusSnapshot, theme: Theme, home: string | undefined): Segment {
	return {
		id: "pwd",
		weight: 2,
		droppable: false,
		separator: "",
		forms: [
			faint(theme, formatCwd(snapshot.cwd, home, 0)),
			faint(theme, formatCwd(snapshot.cwd, home, 1)),
			faint(theme, formatCwd(snapshot.cwd, home, 2)),
		],
	};
}

/**
 * The session's teammate name: the one the team knows it by, from the snapshot.
 *
 * The snapshot has already decided — a name the team does not hold arrives as `null` — so an
 * absent segment is the ordinary answer for a session that is not on the team, and the bar
 * names nobody rather than drawing a word the team never agreed to. Brackets and a brighter
 * token keep the name from reading as a trailing path segment.
 */
export function teammateSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	const name = snapshot.teammateName ? sanitizeLine(snapshot.teammateName) : "";
	if (!name) return null;
	const short = truncateLabel(name, CONFIG.teammateLabelMax);
	const forms = [paint(theme, "meta", `[${name}]`)];
	if (short !== name) forms.push(paint(theme, "meta", `[${short}]`));
	return {
		id: "teammate",
		weight: 3,
		droppable: true,
		separator: separatorInk(theme),
		forms,
	};
}

export function branchSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	if (!snapshot.branch) return null;
	const detached = snapshot.branch === CONFIG.labels.detached;
	const icon = detached ? CONFIG.icons.detached : CONFIG.icons.branch;
	return {
		id: "branch",
		weight: 1,
		droppable: true,
		separator: separatorInk(theme),
		forms: [chip(theme, icon, snapshot.branch, detached ? "warn" : "meta")],
	};
}

export function worktreeSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	const raw = snapshot.statuses.get(CONFIG.worktreeStatusKey);
	if (!raw) return null;
	const icon = CONFIG.icons.worktree;
	const separator = separatorInk(theme);
	const label = chipLabel(raw);
	if (!label) {
		return { id: "worktree", weight: 3, droppable: true, separator, forms: [paint(theme, "ok", icon)] };
	}
	const short = truncateLabel(label, CONFIG.worktreeLabelMax);
	const forms = [chip(theme, icon, label, "ok")];
	if (short !== label) forms.push(chip(theme, icon, short, "ok"));
	forms.push(paint(theme, "ok", icon));
	return { id: "worktree", weight: 3, droppable: true, separator, forms };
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
	const icon = paint(theme, "accent", CONFIG.icons.http);
	const port = chipLabel(published);
	return {
		id: "ports",
		weight: 3,
		droppable: true,
		separator: separatorInk(theme),
		forms: [...new Set([port ? `${icon} ${paint(theme, "accent", port)}` : icon, icon])],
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
 * text last, keeping the count (`✗1`) instead of collapsing to a bare glyph.
 */
export function alertSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	const alerts = [...snapshot.statuses.entries()]
		.filter(([key]) => isAlert(key))
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([, value]) => sanitize(value))
		.filter(Boolean);
	if (alerts.length === 0) return null;
	const separator = separatorInk(theme);
	return {
		id: "alert",
		weight: 1,
		droppable: false,
		separator,
		forms: [alerts.join(separator), alerts.map((status) => compactStatus(status)).join(" ")],
	};
}

/**
 * The mode: `≡ plan` while planning, `⚑ lead` while a session holds the board's
 * seat, `▶ auto` otherwise.
 *
 * A mode owns its flag, so the presence of a mode's status key is what the bar
 * reads; the mode's word and colour are the bar's own, so neither the plan file
 * name nor a truncated chip can reach it. Plan wins a bar carrying both keys, the
 * same precedence the branch reader takes, so a stale chip cannot advertise the
 * weaker mode. Planning wears `warn`, the same role the composer's border takes
 * while it is on; the seat wears `accent`, because it is a place the session chose
 * rather than a warning; and `auto` wears `meta`, so a coloured chip on this slot
 * means a mode holds something and the resting default stays quiet. The mode leads
 * the resource line, before the gauge, so it is read before how much room is left.
 * A session without either mode still reads `auto`: that is the mode it is in.
 */
export function modeSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	const [planKey, leadKey] = CONFIG.modeStatusKeys;
	if (snapshot.statuses.has(planKey)) {
		const plan = paint(theme, "warn", `${CONFIG.icons.planMode} ${CONFIG.labels.planMode}`);
		return { id: "mode", weight: 1, droppable: false, separator: "", forms: [plan, compactStatus(plan)] };
	}
	if (leadKey !== undefined && snapshot.statuses.has(leadKey)) {
		const lead = paint(theme, "accent", `${CONFIG.icons.leadMode} ${CONFIG.labels.leadMode}`);
		return { id: "mode", weight: 1, droppable: false, separator: "", forms: [lead, compactStatus(lead)] };
	}
	const auto = paint(theme, "meta", `${CONFIG.icons.autoMode} ${CONFIG.labels.autoMode}`);
	return { id: "mode", weight: 1, droppable: false, separator: "", forms: [auto] };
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
	const full = others.join(separatorInk(theme));
	// The compact form keeps each status's own colour (see `compactStatus`); a
	// two-token badge keeps its count (`↺ 2` -> `↺2`) instead of collapsing to a
	// bare icon.
	const icons = others.map((status) => compactStatus(status)).join(" ");
	return {
		id: "statuses",
		// Weight 2, ahead of the branch: a status is stated again by the session, while
		// `⎇` is the only thing on the bar that says where the work will land.
		weight: 2,
		droppable: true,
		separator: separatorInk(theme),
		forms: [full, icons],
	};
}

/**
 * The context meter: the share of the window in use, with its gauge stepped down first.
 *
 * `weight: 1` used to hold two rules that disagree — the number must never drop, the gauge must
 * never shrink — and the first won, so ten blocks outlived `/200k`, the price and the token
 * counts. `CONFIG.gaugeShape` splits them: the ladder is the first thing a short bar spends, and
 * its floor is the number.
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
	// The mode always leads this segment, so the separator prints on every frame;
	// the gauge's offset is the mode's width, not whether one is present.
	return {
		id: "context",
		weight: CONFIG.gaugeShape,
		droppable: false,
		separator: separatorInk(theme),
		forms,
	};
}

export function windowSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	if (snapshot.context.contextWindow <= 0) return null;
	return {
		id: "window",
		weight: 3,
		droppable: true,
		separator: "",
		forms: [faint(theme, `/${formatTokens(snapshot.context.contextWindow)}`)],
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
		weight: 2,
		droppable: true,
		separator: separatorInk(theme),
		forms: [paint(theme, "meta", formatCost(total, snapshot.currency))],
	};
}

/**
 * The records nothing could price: the identity line's second decision.
 *
 * A total that leaves records out is a reading a reader cannot use, and it is a gap they act on
 * (`/bytefly prices` names each model's key) rather than a measurement — so it sits in the run that
 * starts with an alert, not inside the price. `droppable: false` with a compact floor: the count may
 * shrink to `?3`, never to silence, because a silent bar was the whole reason the count exists.
 */
export function unpricedSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	const { unpriced } = snapshot.usage;
	if (unpriced === 0) return null;
	const leftOut = unpriced === 1 ? "1 unpriced" : `${unpriced} unpriced`;
	return {
		id: "unpriced",
		weight: 2,
		droppable: false,
		separator: separatorInk(theme),
		forms: [paint(theme, "warn", leftOut), paint(theme, "warn", `${GLYPHS.unknown}${unpriced}`)],
	};
}

/**
 * Child-run spend, next to the session's own cost and never inside it: a
 * subagent runs in its own process, so its tokens are not the session's. The
 * roll-up covers the ledger's retained window (the last 500 runs).
 */
export function delegationSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	const { runs, usage } = snapshot.delegation;
	if (runs === 0) return null;
	const icon = CONFIG.icons.delegation;
	const cost = formatCost(usage.cost, snapshot.currency);
	// Detailed first; the run count survives longer than the price, because "some
	// delegation happened" is the part a narrow bar can still say. One ink: the total is the
	// family's brightest member, and this is the subtraction beside it.
	const forms = [
		paint(theme, "faint", `${icon} ${runs} · ${cost}`),
		paint(theme, "faint", `${icon} ${cost}`),
		paint(theme, "faint", `${icon} ${runs}`),
		paint(theme, "faint", icon),
	];
	return {
		id: "delegation",
		weight: 4,
		droppable: true,
		separator: separatorInk(theme),
		forms,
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
		weight: 4,
		droppable: true,
		separator: separatorInk(theme),
		forms: [faint(theme, parts.join(" "))],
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
		weight: 5,
		droppable: true,
		separator: separatorInk(theme),
		forms: [faint(theme, parts.join(" "))],
	};
}

export function modelSegment(snapshot: StatusSnapshot, theme: Theme): Segment {
	const model = snapshot.model;
	if (!model) {
		// No model selected: a muted note, not an accent-colored pseudo-model.
		return {
			id: "model",
			weight: 1,
			droppable: false,
			separator: "",
			forms: [paint(theme, "meta", CONFIG.labels.noModel)],
		};
	}
	// Only several providers make the name ambiguous, and an id that already carries
	// its provider (`deepseek/deepseek-v4-pro`) would only say it twice.
	const qualify = snapshot.providerCount > 1 && !model.id.toLowerCase().startsWith(model.provider.toLowerCase());
	const provider = qualify ? `(${model.provider}) ` : "";
	return {
		id: "model",
		weight: 1,
		droppable: false,
		separator: "",
		forms: [paint(theme, "accent", `${provider}${model.id}`), paint(theme, "accent", model.id)],
	};
}

export function thinkingSegment(snapshot: StatusSnapshot, theme: Theme): Segment | null {
	if (!snapshot.model?.reasoning) return null;
	const level = snapshot.thinkingLevel ?? "off";
	// The reasoning scale is Pi's own seven-token ramp, not a design role: a
	// level colors itself from `thinkingColor`.
	const color = thinkingColor(level);
	return {
		id: "thinking",
		weight: 2,
		droppable: true,
		separator: separatorInk(theme),
		forms: [theme.fg(color, level)],
	};
}
