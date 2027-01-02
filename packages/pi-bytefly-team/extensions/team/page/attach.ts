/**
 * The page another session serves, and how this session watches it.
 *
 * A note beside the cards names the page on the port; only a page that answers is one to attach
 * to. This module owns the watched pointer and the three doors over it: finding a live note,
 * attaching to it, reporting it, and dropping a note that stopped answering. Status and stale
 * dropping also read the note from the store directory, so a replacement session that never ran
 * `/board` still sees or clears the page another process serves.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { BoardStore } from "../card/door.ts";
import {
	clearPointer,
	type PagePointer,
	type ProbeFetch,
	probePage,
	readPointer,
	urlOf,
} from "../card/page-pointer.ts";
import type { BoardPageStatus, PageStart, StaleDrop } from "./types.ts";

/** The watched pointer and its doors. */
export interface PageAttachment {
	/** The pointer for a page that answers, or undefined when it does not. */
	existing(store: BoardStore): Promise<PagePointer | undefined>;
	/** Watch a page this session attached to, telling the opener its address. */
	attach(
		pointer: PagePointer,
		store: BoardStore,
		openPage: (url: string) => void,
	): Extract<PageStart, { kind: "attached" }>;
	/** What the page status answers for a watched or directory-served page. */
	status(store?: BoardStore): Promise<BoardPageStatus>;
	/** Drop the watched or directory note if it no longer answers. */
	dropStale(ctx: ExtensionContext, dirOf: (ctx: ExtensionContext) => Promise<string>): Promise<StaleDrop>;
}

const attachedStatus = async (pointer: PagePointer, probe?: ProbeFetch): Promise<BoardPageStatus> => {
	const answers = await probePage(pointer, probe);
	return {
		running: false,
		attached: true,
		...(answers ? {} : { stale: true }),
		port: pointer.port,
		url: urlOf(pointer),
	};
};

export function createPageAttachment(probe?: ProbeFetch): PageAttachment {
	/** The page another session serves, when this session opened that one instead. */
	let attachedTo: PagePointer | undefined;

	return {
		async existing(store) {
			// Somebody may already serve this repository: a note beside the cards says so, and
			// only the page answering it is one to attach to.
			const existing = await readPointer(store.dir);
			if (existing !== undefined && (await probePage(existing, probe))) {
				attachedTo = existing;
				return existing;
			}
			attachedTo = undefined;
			return undefined;
		},

		attach(pointer, store, openPage) {
			attachedTo = pointer;
			openPage(urlOf(pointer));
			return {
				kind: "attached",
				port: pointer.port,
				url: urlOf(pointer),
				repo: store.name(),
				where: store.where(),
			};
		},

		async status(store) {
			if (attachedTo !== undefined) return attachedStatus(attachedTo, probe);
			if (store === undefined) return { running: false };
			const pointer = await readPointer(store.dir);
			if (pointer === undefined) return { running: false };
			return attachedStatus(pointer, probe);
		},

		async dropStale(ctx, dirOf) {
			const watched = attachedTo;
			if (watched !== undefined && (await probePage(watched, probe))) return "live";
			const dir = await dirOf(ctx);
			const pointer = await readPointer(dir);
			if (pointer === undefined) {
				attachedTo = undefined;
				return "gone";
			}
			if (await probePage(pointer, probe)) return "live";
			const dropped = await clearPointer(dir, pointer.token);
			attachedTo = undefined;
			return dropped ? "dropped" : "gone";
		},
	};
}
