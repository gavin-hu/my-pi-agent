/**
 * The neutral artifact protocol: how a store asks loaded providers what they still hold, what they
 * landed, and how a landing is announced back to the store that owns the artifact's ledger.
 *
 * Base owns the artifact stores it writes (the plan store today) and does not know which pack, if
 * any, records an artifact's use. A pack that does know answers over `pi.events`, the same bus every
 * other cross-extension contract travels on because Pi loads each extension with its own module
 * cache. With no provider listening — solo work, or the facet switched off — a held collect answers
 * an empty set and a landed collect answers an empty list, so the store keeps its own bound and
 * touches no facet directory.
 *
 * Two collects and one event, all data-only:
 *
 * - `ARTIFACT_HELD_CHANNEL` (`artifact.held`): the caller names an artifact kind and a store
 *   directory and asks every provider to report the names in that store it still holds. Providers
 *   may answer a refusal instead of a set; a caller must refuse its pass rather than treat an
 *   unreadable provider as nothing held.
 * - `ARTIFACT_LANDED_COLLECT_CHANNEL` (`artifact.landed` catch-up): the same query shape unbound to
 *   one live event, so a start can repair historical landings behind whatever provider remembers
 *   them.
 * - `ARTIFACT_LANDED_CHANNEL` (`artifact.landed`): one artifact was merged, carrying its kind,
 *   name, merge sha, landing instant and (when known) the hand that landed it. A listener closes
 *   only the kind it owns.
 *
 * Value-only: channels, types, payload guards and the collect/answer helpers. No file is read and
 * no extension is named.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { messageOf } from "../base/errors.ts";
import { accepted, type Decoded, defineChannel, isRecord, refused } from "./channel.ts";

/** The bus slice these helpers use: an extension's `events`, or absent in a host that has none. */
export type ArtifactHost = Pick<ExtensionAPI, "events"> | undefined;

/** EventBus channel: one artifact landed; listeners whose kind matches close its ledger. */
export const ARTIFACT_LANDED_CHANNEL = "my-pi-agent/artifact-landed";

/** Payload on {@link ARTIFACT_LANDED_CHANNEL}: one landed artifact. */
export interface ArtifactLandedEvent {
	/** What kind of artifact landed, e.g. `plan`. */
	kind: string;
	/** The artifact's name inside its store. */
	name: string;
	/** The merge commit that landed it. */
	merge: string;
	/** Epoch ms of the landing, which the close records. */
	at: number;
	/** The hand that landed it, when the record names one. */
	by?: string;
}

/** EventBus channel: a collect asking providers which names in one store they still hold. */
export const ARTIFACT_HELD_CHANNEL = "my-pi-agent/artifact-held";

/**
 * What one held provider answers: the names still held, or why it cannot say.
 *
 * A refusal is distinct from an empty set because an unreadable provider is not proof that nothing
 * is held; a caller refusing its pass is the only direction that cannot delete a live artifact.
 */
export type ArtifactHeld = ReadonlySet<string> | { readonly refused: string };

/** Payload on {@link ARTIFACT_HELD_CHANNEL}. */
export interface ArtifactHeldCollect {
	/** The kind of artifact whose store is being swept. */
	kind: string;
	/** The store directory whose entry names the question is about. */
	dir: string;
	/**
	 * Report this provider's answer. Call it synchronously from the listener, with the answer or a
	 * promise of it; every provider's answer is awaited and merged by the caller.
	 */
	report(answer: ArtifactHeld | Promise<ArtifactHeld>): void;
}

/** EventBus channel: a collect asking providers for historical landings of one artifact kind. */
export const ARTIFACT_LANDED_COLLECT_CHANNEL = "my-pi-agent/artifact-landed-collect";

/** What one landed provider answers: the rows it remembers, or why it cannot say. */
export type ArtifactLandedAnswer = readonly ArtifactLandedEvent[] | { readonly refused: string };

/** Payload on {@link ARTIFACT_LANDED_COLLECT_CHANNEL}. */
export interface ArtifactLandedCollect {
	/** The kind of artifact whose historical landings are asked for. */
	kind: string;
	/** The store directory the rows' names are relative to. */
	dir: string;
	/** Report this provider's answer synchronously, with the rows or a promise of them. */
	report(answer: ArtifactLandedAnswer | Promise<ArtifactLandedAnswer>): void;
}

/** What every provider is asked: the artifact kind and the store directory. */
export interface ArtifactQuery {
	kind: string;
	dir: string;
}

/** A held-name provider: asks the store it is handed and answers names or a refusal. */
export type ArtifactHeldProvider = (query: ArtifactQuery) => ArtifactHeld | Promise<ArtifactHeld>;

/** A landed-artifact provider: asks the store it is handed and answers historical rows or a refusal. */
export type ArtifactLandedProvider = (query: ArtifactQuery) => ArtifactLandedAnswer | Promise<ArtifactLandedAnswer>;

/** Whether an untrusted payload is a landing event, and its normalized shape when it is. */
export function readArtifactLanded(payload: unknown): ArtifactLandedEvent | undefined {
	if (typeof payload !== "object" || payload === null) return undefined;
	const fields = payload as Record<string, unknown>;
	const { kind, name, merge, at, by } = fields;
	if (typeof kind !== "string" || kind.trim() === "") return undefined;
	if (typeof name !== "string" || name.trim() === "") return undefined;
	if (typeof merge !== "string" || merge === "") return undefined;
	if (typeof at !== "number" || !Number.isFinite(at)) return undefined;
	if (by !== undefined && typeof by !== "string") return undefined;
	return {
		kind,
		name,
		merge,
		at,
		...(by === undefined ? {} : { by }),
	};
}

function decodeLanded(payload: unknown): Decoded<ArtifactLandedEvent> {
	const event = readArtifactLanded(payload);
	return event === undefined ? refused() : accepted(event);
}

function decodeHeldCollect(data: unknown): Decoded<ArtifactHeldCollect> {
	if (
		!isRecord(data) ||
		typeof data.kind !== "string" ||
		typeof data.dir !== "string" ||
		typeof data.report !== "function"
	) {
		return refused();
	}
	return accepted(data as unknown as ArtifactHeldCollect);
}

function decodeLandedCollect(data: unknown): Decoded<ArtifactLandedCollect> {
	if (
		!isRecord(data) ||
		typeof data.kind !== "string" ||
		typeof data.dir !== "string" ||
		typeof data.report !== "function"
	) {
		return refused();
	}
	return accepted(data as unknown as ArtifactLandedCollect);
}

/** Artifact landed channel: a listener closes the ledger of the kind it owns. */
export const ARTIFACT_LANDED = defineChannel<ArtifactLandedEvent>(ARTIFACT_LANDED_CHANNEL, decodeLanded);

/** Artifact held collect channel: sweep asks providers which names they still hold. */
export const ARTIFACT_HELD = defineChannel<ArtifactHeldCollect>(ARTIFACT_HELD_CHANNEL, decodeHeldCollect);

/** Artifact landed collect channel: a start asks for historical landings. */
export const ARTIFACT_LANDED_COLLECT = defineChannel<ArtifactLandedCollect>(
	ARTIFACT_LANDED_COLLECT_CHANNEL,
	decodeLandedCollect,
);

function refusalOf(reason: unknown): { readonly refused: string } {
	const message = reason instanceof Error ? messageOf(reason) : String(reason);
	return { refused: `an artifact provider could not answer: ${message}` };
}

/**
 * Ask every loaded provider which names in `query.dir` it still holds.
 *
 * No provider answers an empty set, which is the solo store's bound and nothing more. A provider
 * refusal — spoken or thrown — refuses the whole collect: names from another provider cannot vouch
 * for a store the refusing provider could not read.
 */
export async function collectArtifactHeld(host: ArtifactHost, query: ArtifactQuery): Promise<ArtifactHeld> {
	const claims: Promise<ArtifactHeld>[] = [];
	ARTIFACT_HELD.emit(host, {
		kind: query.kind,
		dir: query.dir,
		report(answer: ArtifactHeld | Promise<ArtifactHeld>): void {
			claims.push(Promise.resolve(answer));
		},
	} satisfies ArtifactHeldCollect);
	if (claims.length === 0) return new Set();
	const settled = await Promise.allSettled(claims);
	const names = new Set<string>();
	for (const result of settled) {
		if (result.status === "rejected") return refusalOf(result.reason);
		const answer = result.value;
		if ("refused" in answer) return { refused: answer.refused };
		for (const name of answer) names.add(name);
	}
	return names;
}

/**
 * Ask every loaded provider for the historical landings of `query.kind` in `query.dir`.
 *
 * Rows from several providers merge by kind and name, keeping the newest landing; the answer is
 * sorted by kind then name. No provider answers an empty list. A refusal or a throw refuses the
 * collect, as it does for held names.
 */
export async function collectArtifactLanded(host: ArtifactHost, query: ArtifactQuery): Promise<ArtifactLandedAnswer> {
	const claims: Promise<ArtifactLandedAnswer>[] = [];
	ARTIFACT_LANDED_COLLECT.emit(host, {
		kind: query.kind,
		dir: query.dir,
		report(answer: ArtifactLandedAnswer | Promise<ArtifactLandedAnswer>): void {
			claims.push(Promise.resolve(answer));
		},
	} satisfies ArtifactLandedCollect);
	if (claims.length === 0) return [];
	const settled = await Promise.allSettled(claims);
	const byName = new Map<string, ArtifactLandedEvent>();
	for (const result of settled) {
		if (result.status === "rejected") return refusalOf(result.reason);
		const answer = result.value;
		if (!Array.isArray(answer)) return answer as { readonly refused: string };
		for (const raw of answer) {
			const event = readArtifactLanded(raw);
			if (event === undefined || event.kind !== query.kind) continue;
			const key = `${event.kind}\u0000${event.name}`;
			const previous = byName.get(key);
			if (previous === undefined || event.at >= previous.at) byName.set(key, event);
		}
	}
	return [...byName.values()].sort(
		(left, right) => left.kind.localeCompare(right.kind) || left.name.localeCompare(right.name),
	);
}

/** Answer held collects for one artifact kind; returns the unsubscribe. */
export function answerArtifactHeld(host: ArtifactHost, kind: string, provider: ArtifactHeldProvider): () => void {
	return ARTIFACT_HELD.on(host, (request) => {
		if (request.kind !== kind) return;
		const query: ArtifactQuery = { kind, dir: request.dir };
		try {
			request.report(provider(query));
		} catch (error) {
			request.report(Promise.reject(error));
		}
	});
}

/** Answer historical-landing collects for one artifact kind; returns the unsubscribe. */
export function answerArtifactLanded(host: ArtifactHost, kind: string, provider: ArtifactLandedProvider): () => void {
	return ARTIFACT_LANDED_COLLECT.on(host, (request) => {
		if (request.kind !== kind) return;
		const query: ArtifactQuery = { kind, dir: request.dir };
		try {
			request.report(provider(query));
		} catch (error) {
			request.report(Promise.reject(error));
		}
	});
}
