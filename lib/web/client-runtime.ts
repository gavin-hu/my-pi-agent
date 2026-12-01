/**
 * The browser runtime the three page clients splice into their bundles: the element builder,
 * the "is the user typing?" test, the status line, the live chip's painter, the JSON POST,
 * and the event-stream client.
 *
 * Surfaces had written each of these for themselves, and because a bundle is a
 * template literal no type checker and no AST scan ever compared them: the plan's
 * `el(tag, className)` and the board's `el(tag, className, text)` were two builders, and
 * the plan's `typing` compared `INPUT` where the board's lowercased the tag. The stream was
 * the worst of them, with three state machines that disagreed about what a dropped
 * connection means. Each is now one body, written here as real TypeScript, and each client
 * carries the *source* (`CLIENT_RUNTIME_JS`) the same way it carries `plural` and the class
 * table.
 *
 * The functions are plain JavaScript on purpose: their text is spliced into a bundle as a
 * value, so no annotation may survive into the string and none of `.replace`'s replacement
 * patterns may appear in a body.
 * The DOM is reached through `globalThis`, because this project compiles without a DOM
 * lib — the cast names the guarantee the page makes: it is a browser, and it has one.
 */

import type { ChipTone } from "./markup.ts";
import { pageSource } from "../core/render.ts";

/**
 * The pieces of a DOM node the runtime touches, and the ones a page client needs beyond
 * it. The page supplies the real thing; this is the shape its bundle is typed against.
 */
export interface ClientNode {
	className: string;
	textContent: string | null;
	title: string;
	hidden: boolean;
	href: string;
	id: string;
	style: { width: string };
	type: string;
	scrollTop: number;
	contains(other: ClientNode | null): boolean;
	focus(options?: { preventScroll?: boolean }): void;
	classList: { add(name: string): void; remove(name: string): void; toggle(name: string, on?: boolean): void };
	setAttribute(name: string, value: string): void;
	getAttribute(name: string): string | null;
	removeAttribute(name: string): void;
	appendChild(child: ClientNode): void;
	remove(): void;
	replaceChildren(): void;
	querySelector(selector: string): ClientNode | null;
	querySelectorAll(selector: string): ArrayLike<ClientNode>;
	scrollIntoView?(options?: { block?: string }): void;
	addEventListener(type: string, listener: (event: { target?: unknown }) => void): void;
}

/** What `document.createElement` has to answer for these helpers. */
interface RuntimeDocument {
	createElement(tag: string): ClientNode;
}

/** One frame off a stream, as a listener reads it: the event's name and the server's text. */
export interface StreamEvent {
	type: string;
	data?: string;
}

/** The part of an `EventSource` the stream client uses, and the whole of what it needs. */
interface EventStream {
	onopen: ((event: StreamEvent) => void) | null;
	onerror: ((event: StreamEvent) => void) | null;
	onmessage: ((event: StreamEvent) => void) | null;
	addEventListener(name: string, listener: (event: StreamEvent) => void): void;
	close(): void;
}

/** The states a served page's stream may be in: the one list of them. */
export type LiveState = "connecting" | "live" | "reconnecting" | "dead";

/** What a page tells its stream: where to listen, what a state says, and what a frame is. */
export interface LiveStreamOptions {
	/** Where the stream is served, prefix and all, and no query: the token below is the query. */
	url: string;
	/**
	 * The token this page's own requests carry, or `undefined` for a page that has none.
	 *
	 * Required, so a page says which it is. A stream is a request like any other — it is
	 * behind whatever the mount's router checks — and a page that wrote its own query could
	 * drop the token without a checker or a reader noticing the hole.
	 */
	token: string | undefined;
	/** Named frames the page wants beside the default `message`. */
	events?: readonly string[];
	/**
	 * Failed connects in a row before the stream is dead.
	 *
	 * The browser retries an `EventSource` by itself, so a count is the only thing a page
	 * has to say which retry is no longer a blip. Defaults to three.
	 */
	attempts?: number;
	/** Paint one state in the page's own words: the chip's tone, its word, and its hover. */
	words(state: LiveState): void;
	/** One frame arrived, named or not. */
	frame(event: StreamEvent): void;
}

/** A running stream: the page's one way to end it. */
export interface LiveStream {
	/** Stop listening. A late state is never painted, and the socket is released. */
	close(): void;
}

/**
 * One element with an optional class and text.
 *
 * `text` is set as `textContent`, never parsed: a card title and a plan's prose are both
 * model- or user-written, and the one property that cannot execute is the one to use.
 */
export function el(tag: string, className?: string, text?: string | null): ClientNode {
	// Reached through `globalThis` and cast here, because this project compiles without a
	// DOM lib; the cast names what the page guarantees — it is a browser, and it has one.
	const node = (globalThis as unknown as { document: RuntimeDocument }).document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined && text !== null) node.textContent = String(text);
	return node;
}

/**
 * A status tag as a node: the kit's class and tone, and the label as text.
 *
 * The string twin ({@link chip}) also takes a trusted `icon`; a node never parses, so this one
 * takes a label and whatever needs no markup. A page whose script builds a tag asks here rather
 * than spelling `bf-tag` in a bundle no type checker reads.
 */
export function chipNode(options: { label: string; tone?: ChipTone }): ClientNode {
	return el("span", options.tone ? "bf-tag bf-tone--" + options.tone : "bf-tag", options.label);
}

/**
 * Whether a key event landed in a field, where every key is text rather than a shortcut.
 *
 * The tag is lowercased once, so a document parsed as XHTML (`tagName` upper case) and a
 * page built by `createElement` (`tagName` lower case) both answer the same.
 */
export function typing(target: { tagName?: string; isContentEditable?: boolean }): boolean {
	if (!target || !target.tagName) return target?.isContentEditable === true;
	const tag = target.tagName.toLowerCase();
	return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable === true;
}

/**
 * Paint a status line: its text, the same text as its tooltip, and its tone's class.
 *
 * The status slot is the page's own id, so the caller passes the node; what is shared is
 * the rule that a tone is a `bf-status--*` class and that the text is also the title (a
 * clamped line has no other way to be read).
 */
export function paintStatus(node: ClientNode, text: string, kind?: string): void {
	node.textContent = text || "";
	node.title = text || "";
	node.className = kind ? "bf-status bf-status--" + kind : "bf-status";
}

/**
 * Paint the live line: the tone's class, the state's word, and its tooltip.
 *
 * What a state *says* is the page's voice — `live · 3m`, `connecting…`, `offline` — so the
 * caller passes the word and the tooltip, and only the shape is shared. A page that starts
 * its line hidden shows it here: a painted state is a state the page can stand behind. The
 * tooltip is left alone when the caller has none, since a page may keep a fixed one.
 */
export function paintLive(node: ClientNode, tone: string, label: string, title?: string): void {
	node.className = "bf-live" + (tone ? " bf-tone--" + tone : "");
	node.hidden = false;
	if (title) node.title = title;
	const text = node.querySelector(".bf-live__text");
	if (text) text.textContent = label;
}

/**
 * Paint one stream state on a live chip: the word and tone every served page shares.
 *
 * The four states are the stream client's, so the pages agree on them and disagree only in what
 * they add — the board appends the frame's age, the review its comment count — which is the
 * suffix. The word and the tone are this table's, because a shared word beside a private colour
 * is the same drift one line lower: the board once painted the retry in the tone the other two
 * kept for a dead stream. A page's own words (`stale`, a settled review) are not stream states,
 * so they stay page-side and paint through `paintLive`.
 *
 * Its body is spliced into a page's script by `pageSource`, so it may spell none of
 * `.replace`'s replacement patterns.
 */
export function paintLiveState(node: ClientNode, state: LiveState, suffix?: string, title?: string): void {
	const after = suffix || "";
	if (state === "live") {
		paintLive(node, "success", "live" + after, title);
		return;
	}
	if (state === "reconnecting") {
		paintLive(node, "warn", "reconnecting…" + after, title);
		return;
	}
	if (state === "dead") {
		paintLive(node, "danger", "offline" + after, title);
		return;
	}
	paintLive(node, "accent", "connecting…" + after, title);
}

/**
 * Follow one event stream: connecting, live, reconnecting, or dead.
 *
 * A live page is one of three surfaces, and each had written its own answer to "the stream
 * errored" — one said reconnecting forever, one said offline on the first blip, and the
 * review's kept a settled state while dropping the connection. The states are the same on
 * all three, so they are decided once, here:
 *
 * - `connecting` — no stream has opened yet;
 * - `live` — it is open, which a frame proves as well as an open event;
 * - `reconnecting` — it was live and the connection went, and the browser is retrying;
 * - `dead` — it has failed `attempts` times in a row without opening, so the page it drew
 *   can no longer be trusted.
 *
 * What each state *says* is the page's: the board's word carries the frame's age, browse's
 * hover the server's own accounting, the review's its comment count and a settled state.
 * So `words` paints, and this owns the transitions and nothing else — plus the two things
 * no page should decide twice: the stream's URL, which carries the page's token, and its
 * teardown, which a page that is going away owes the server. A page with no `EventSource`
 * gets a handle that closes and paints nothing, which leaves its document as the server drew
 * it.
 */
export function liveStream(options: LiveStreamOptions): LiveStream {
	// Cast for the same reason as `el`: this project compiles without a DOM lib, so the cast
	// names the guarantee the page makes — it is a browser, and it has one.
	const Source = (globalThis as unknown as { EventSource?: new (url: string) => EventStream }).EventSource;
	const attempts = options.attempts === undefined ? 3 : options.attempts;
	const names = options.events === undefined ? [] : options.events;
	let state: LiveState = "connecting";
	let misses = 0;
	let ended = false;
	let source: EventStream | null = null;
	const url = options.token ? options.url + "?token=" + encodeURIComponent(options.token) : options.url;

	function setState(next: LiveState): void {
		if (ended || next === state) return;
		state = next;
		options.words(next);
	}

	function close(): void {
		ended = true;
		if (source === null) return;
		source.close();
		source = null;
	}

	// A page that is going away releases its own stream, so the mount's idle grace stops
	// waiting out a teardown. Registered before the socket exists, so every path below — no
	// event source at all, a URL that cannot open, a live one — is released the same way.
	const win = globalThis as unknown as { addEventListener?: (type: string, listener: () => void) => void };
	win.addEventListener?.("pagehide", close);

	/** A failed connect or reconnect attempt: one error is a blip, `attempts` of them is not. */
	function failed(): void {
		if (ended) return;
		misses = misses + 1;
		if (misses >= attempts) setState("dead");
		else if (state === "live" || state === "reconnecting") setState("reconnecting");
	}

	function arrived(event: StreamEvent): void {
		if (ended) return;
		misses = 0;
		setState("live");
		options.frame(event);
	}

	try {
		source = Source === undefined ? null : new Source(url);
	} catch {
		// A URL the page cannot open is not a stream that may come back.
		setState("dead");
		return { close: close };
	}
	if (source === null) return { close: close };
	const stream = source;
	stream.onopen = function () {
		if (ended) return;
		misses = 0;
		setState("live");
	};
	stream.onerror = failed;
	stream.onmessage = arrived;
	for (const name of names) stream.addEventListener(name, arrived);
	return { close: close };
}

/** One answer from the server: whether it accepted, its status, and its parsed body. */
interface PostResult {
	ok: boolean;
	status: number;
	body: unknown;
}

/**
 * POST JSON and read the reply's body, whatever the status.
 *
 * A page that only honoured the happy path would report `server returned 409` where the
 * server had said *why*, so the body is parsed on both branches and the caller decides.
 */
export function postJson(url: string, payload: unknown): Promise<PostResult> {
	return fetch(url, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(payload),
	}).then((response: { ok: boolean; status: number; json(): Promise<unknown> }) =>
		response.json().then(
			(body: unknown): PostResult => ({ ok: response.ok, status: response.status, body }),
			(): PostResult => ({ ok: response.ok, status: response.status, body: null }),
		),
	);
}

/**
 * The prefix this page was served under, as the server wrote it on `<html data-base>`.
 *
 * A session serves several pages on one origin, so a bundle cannot assume it owns the
 * root: `""` at the origin's root, `/files` under a mount. The attribute is read every
 * time rather than cached at load, because a fragment runs in whatever order the bundle
 * lists it and none of them may depend on another having run first.
 */
export function pageBase(): string {
	// Cast for the same reason as `el`: this project compiles without a DOM lib, and the
	// page guarantees a document with a root element.
	const root = (
		globalThis as unknown as { document: { documentElement: { getAttribute(name: string): string | null } } }
	).document.documentElement;
	return root.getAttribute("data-base") ?? "";
}

/**
 * {@link pageBase} on its own, for a bundle to splice at its **outermost** scope.
 *
 * A page's bundle is a stack of fragments, and a fragment's helper is only visible to the
 * ones nested inside it — so this one goes where every fragment can reach it, which is not
 * where the rest of the runtime goes.
 */
export const CLIENT_BASE_JS = pageSource(pageBase);

/**
 * The runtime, as a bundle receives it: the eight bodies, in the order a client reads them.
 *
 * `test` holds each to its module body and proves the string is safe to splice.
 */
export const CLIENT_RUNTIME_JS = [el, chipNode, typing, paintStatus, paintLive, paintLiveState, postJson, liveStream]
	.map(pageSource)
	.join("\n\n");
