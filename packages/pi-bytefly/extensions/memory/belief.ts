/**
 * Peer belief tracking: which keyed project notes changed since this session last looked.
 *
 * The store is shared by panes, and a note with a `key` is one live value of a belief. Recall
 * reports a belief a peer reasserted while this session was running, once, without reporting the
 * session's own writes or a key that simply appeared. State lives in the watch instance the
 * runtime builds per session.
 */

import type { ChangedBelief, MemoryNote, MemoryScope } from "./types.ts";

export interface BeliefWatch {
	/** Snapshot the project notes the session starts from; later assertions are news. */
	reset(project: readonly MemoryNote[]): void;
	/** Record that this session wrote a keyed project note, so its own write is never news to it. */
	markWritten(project: readonly MemoryNote[], scope: MemoryScope, note: MemoryNote | undefined): void;
	/** The beliefs a peer reasserted since the last look, each returned once. */
	take(project: readonly MemoryNote[], actor: string | undefined): ChangedBelief[];
	/** Drop cached state on shutdown. */
	clear(): void;
}

/**
 * What a belief says now, by key: its assertion moment and the text it asserts.
 *
 * The text is part of the value because two writes in one millisecond carry the same moment, and
 * a belief that changed hands in that millisecond is still a change.
 */
function snapshot(project: readonly MemoryNote[]): Map<string, string> {
	const values = new Map<string, string>();
	for (const note of project) {
		if (note.key !== undefined) values.set(note.key, `${note.at ?? ""}|${note.text}`);
	}
	return values;
}

export function createBeliefWatch(): BeliefWatch {
	let seen = new Map<string, string>();
	let moved: ChangedBelief[] = [];

	return {
		reset(project) {
			seen = snapshot(project);
			moved = [];
		},
		markWritten(project, scope, note) {
			// Only the project store is tracked: it is the one panes share, and a loose note has no key.
			if (scope !== "project" || note?.key === undefined) return;
			const stored = project.find((candidate) => candidate.key === note.key);
			if (stored?.key !== undefined) seen.set(stored.key, `${stored.at ?? ""}|${stored.text}`);
		},
		take(project, actor) {
			const fresh = snapshot(project);
			for (const [key, assertion] of fresh) {
				// A belief that appeared is not one that moved: the block already carries its line, so
				// naming it as a peer's reassertion would report the reader's own news back at it.
				if (!seen.has(key)) continue;
				if (seen.get(key) === assertion) continue;
				const note = project.find((candidate) => candidate.key === key);
				if (note === undefined) continue;
				// An unattributed peer is still a peer: only a known local label proves it is ours.
				if (actor !== undefined && note.by === actor) continue;
				moved.push({
					key,
					...(note.by === undefined ? {} : { by: note.by }),
					...(note.at === undefined ? {} : { at: note.at }),
				});
			}
			seen = fresh;
			const answer = moved;
			moved = [];
			return answer;
		},
		clear() {
			seen = new Map();
			moved = [];
		},
	};
}
