/**
 * The client half of a served page's stream: one `EventSource` state machine, and the fold
 * that decides its states with no socket and no DOM.
 *
 * A live page is one of four states — `connecting`, `live`, `reconnecting`, `dead` — and each
 * page used to answer "the stream errored" its own way: one said reconnecting forever, one said
 * offline on the first blip, and the review's kept a settled state while dropping the connection.
 * The states are the same on all four pages, so they are decided once here. What a state *says*
 * is the page's own (`words`), and so is what a frame means (`frame`).
 *
 * {@link next} is the table, pure: the suite drives every transition without a stand-in for
 * the browser. {@link liveStream} is the shell — the event source, the two things no page should
 * decide twice (the URL that carries its token, and the teardown it owes the server), the
 * `pagehide` release, and the one moment a page must do something of its own: a stream that came
 * back after a drop, which is the only evidence a page has that it missed a frame.
 *
 * **A drop is a hole in the record, and only the page knows what to put in it.** A frame the server
 * sent while the tab slept, lost its network, or sat backgrounded on a phone lands nowhere, and the
 * state table cannot tell a page that: `live` after a reconnect is a claim about the socket, not
 * about the document. So the shell reports the re-open through `sync` and the page catches up its
 * own way — a refetch, a re-read of a store, nothing for a page with no state to reconcile. The
 * first open is not a re-open: a page that has just booted was sent everything it has.
 *
 * A body spliced into a page is JavaScript on its own: no imports, no type it names from
 * another module, and no `.replace` replacement pattern. Both functions below are spliced.
 */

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
	/** Extra query parameters carried beside the token, e.g. a board viewer id. */
	query?: Readonly<Record<string, string | undefined>>;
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
	/**
	 * The stream came back after a drop, so frames may have been sent that this page never saw.
	 *
	 * Called once per re-open and never on the first open. A page with nothing to reconcile omits
	 * it; one that keeps a document re-reads it, which is the whole reason the hook exists.
	 */
	sync?(): void;
}

/** A running stream: the page's one way to end it. */
interface LiveStream {
	/** Stop listening. A late state is never painted, and the socket is released. */
	close(): void;
}

/** What one attempt did: the socket opened or a frame arrived, or it failed. */
type LiveEvent = "open" | "failed";

/** The state and the run of failures the next attempt starts from. */
interface LiveFold {
	readonly state: LiveState;
	readonly misses: number;
}

/**
 * One attempt folded into the stream's state — the whole transition table, with no socket.
 *
 * `open` is a connection or a frame, and it is proof of life: the run of failures resets and the
 * stream is `live`, whatever it was before, because a stream that came back is not dead.
 *
 * `failed` counts the run. `attempts` of them is `dead`: the page it drew can no longer be
 * trusted. Short of that, a stream that had opened is `reconnecting` — the browser is retrying,
 * and the page says so — while one that never opened stays where it was, because a word about a
 * connection nobody made is a word about nothing.
 */
export function next(state: LiveState, misses: number, event: LiveEvent, attempts: number): LiveFold {
	if (event === "open") return { state: "live", misses: 0 };
	const failed = misses + 1;
	if (failed >= attempts) return { state: "dead", misses: failed };
	if (state === "live" || state === "reconnecting") return { state: "reconnecting", misses: failed };
	return { state, misses: failed };
}

/**
 * Follow one event stream: connecting, live, reconnecting, or dead.
 *
 * A page with no `EventSource` gets a handle that closes and paints nothing, which leaves its
 * document as the server drew it.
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
	/** Whether this page has ever been connected, by an open event or by a frame. */
	let opened = false;
	let source: EventStream | null = null;
	const parts: string[] = [];
	if (options.token !== undefined) parts.push("token=" + encodeURIComponent(options.token));
	const query = options.query ?? {};
	for (const key of Object.keys(query)) {
		const value = query[key];
		if (value !== undefined) parts.push(encodeURIComponent(key) + "=" + encodeURIComponent(value));
	}
	const url = parts.length === 0 ? options.url : options.url + "?" + parts.join("&");

	function setState(next: LiveState): void {
		if (ended || next === state) return;
		state = next;
		options.words(next);
	}

	/** Fold one attempt through the table, and paint what it decided. */
	function settle(event: LiveEvent): void {
		const after = next(state, misses, event, attempts);
		misses = after.misses;
		setState(after.state);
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
		settle("failed");
	}

	function arrived(event: StreamEvent): void {
		if (ended) return;
		// A frame is a connection, whether or not its open event reached the page first.
		opened = true;
		settle("open");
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
		// Read before the state moves: this open is a re-open only if the page was connected before.
		const resume = opened;
		opened = true;
		settle("open");
		if (resume) options.sync?.();
	};
	stream.onerror = failed;
	stream.onmessage = arrived;
	for (const name of names) stream.addEventListener(name, arrived);
	return { close: close };
}
