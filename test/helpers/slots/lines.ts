/**
 * What a lease says when it waits, reclaims, or runs outside one.
 *
 * Every line is one sentence a reader can act on, and every one names the slot it is about: a slot
 * is the only thing that connects a waiting pane to the pane it waits for, so a message without an
 * index is a message nobody can follow. The prefix is greppable, in the habit `check-lock:` set.
 */

/** What every line starts with, so one of them is greppable in a long run's output. */
export const SLOT_PREFIX = "slots:";

/** How long a lease has been held, in whole seconds. */
function age(tookAt: number, now: number): string {
	return `${Math.max(0, Math.round((now - tookAt) / 1000))}s`;
}

/** A run waiting for a seat: which slot, who holds it, and how long it has been. */
export function waitingLine(index: number, pid: number, tookAt: number, now: number): string {
	return `${SLOT_PREFIX} waiting for slot ${index}, held by pid ${pid} for ${age(tookAt, now)} — ${SLOT_PREFIX} holds one browser or one spawning file at a time`;
}

/** A lease reclaimed from a run that is gone, or one whose record outlived its pid. */
export function reclaimedLine(index: number, pid: number, tookAt: number, now: number, why: string): string {
	return `${SLOT_PREFIX} reclaimed slot ${index} from pid ${pid} after ${age(tookAt, now)} (${why})`;
}

/**
 * A run that never got a seat and booted outside the lease.
 *
 * This is the one outcome where two panes believe they are alone, so it names the lapse and the two
 * things a reader can do rather than reporting a wait — the same trade the run lock made, kept
 * because a pane that never starts is worse than one that runs under contention it was told about.
 */
export function outsideLine(slots: number, waitedMs: number): string {
	const waited = `${Math.max(0, Math.round(waitedMs / 1000))}s`;
	return `${SLOT_PREFIX} waited ${waited} for one of ${slots} slots and is running outside the lease — the bounded-concurrency guarantee has lapsed here; kill the other pane, or raise \`slots\` in the slot directory's \`budget.json\` if this machine really holds more`;
}

/** A lease that joined the browser a slot already owned, rather than booting a second one. */
export function joinedLine(index: number, pid: number): string {
	return `${SLOT_PREFIX} joined slot ${index}'s browser, booted by pid ${pid}`;
}

/**
 * A dead run's browser: the next lease killed it, because nothing else can.
 *
 * A browser closes with the run that booted it, so one still standing belongs to a run that was killed
 * before it could — and its pid in the slot's record is the only handle anybody has on it.
 */
export function droppedLine(index: number, pid: number): string {
	return `${SLOT_PREFIX} dropped slot ${index}'s browser (pid ${pid}), left by a run that did not close it`;
}

/**
 * A browser a dead run left, ended by the next run's reap.
 *
 * The owner is named beside the browser because the pair is the identity: the owner says the run is
 * gone, the browser says what was ended, and the directory says which record asked for it. A browser
 * the launch could not name is reported as such rather than left silent, since the sweep still happened.
 */
export function reapedLine(ownerPid: number, browserPid: number | undefined, dir: string): string {
	const booted = browserPid === undefined ? "a browser it could not name" : `browser pid ${browserPid}`;
	return `${SLOT_PREFIX} dropped ${booted} left by pid ${ownerPid}, and swept ${dir}`;
}

/** How long a lease is, in the unit a reader thinks in: minutes from a minute up, seconds below it. */
function duration(ms: number): string {
	const whole = Math.max(0, Math.round(ms / 1000));
	return whole < 60 ? `${whole}s` : `${Math.round(whole / 60)}m`;
}

/**
 * A run meeting another one: which run holds the box, for how long, and what that means.
 *
 * It names the pid and the age rather than the load, because a load average is the symptom and the
 * other run is the cause — and it says what to do with a red, since the red itself already named its
 * own test and its own wait.
 *
 * A run past its lease gets a second clause, and it is the whole reason the line exists: a run that
 * outlives its lease is either a long gate or a wedge, and dropping it from the line at that point
 * is how a 20-minute-old `bun test` stayed invisible (#1726). The advice is conditional because the
 * group is: a run `bun run check:suite` started leads its own group, so a signal to `-pid` ends it
 * whole, while a bare `bun test` from a shell does not — and a reader who guessed wrong would signal
 * their own shell's group.
 */
export function runLine(pid: number, tookAt: number, now: number, staleAt?: number): string {
	const line = `${SLOT_PREFIX} another run holds this box (pid ${pid}, ${age(tookAt, now)} in) — waits on this machine may starve, and a red under it is the machine rather than the case`;
	if (staleAt === undefined || now - tookAt < staleAt) return line;
	return `${line}; it is past its ${duration(staleAt)} lease, so it is wedged unless it is a long gate — \`ps -p ${pid}\` says which, and a run \`bun run check:suite\` started leads its own group, so \`kill -- -${pid}\` ends it whole`;
}
