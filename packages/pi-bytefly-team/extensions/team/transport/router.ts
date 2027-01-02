/**
 * The board page's router: one request in, one response out, and every policy the
 * served surface obeys decided here.
 *
 * The page reads. It cannot change a card, so what is left to decide is the `Host`
 * allowlist, the token in the URL, and which reads exist — a method that would write is
 * refused by the method list before a handler is reached. The guards themselves are
 * the served-page kit's — this module only decides the order and the sentences.
 *
 * Nothing here knows what a board is. The snapshot arrives as `view()` and the document
 * as `page()`, both supplied by `page/lifecycle.ts`, so this file can be tested with a fake store
 * and no server.
 */

import {
	cssResponse,
	envelopeRefusal,
	eventHeaders,
	jsonError,
	jsonResponse,
	pageHeaders,
	parseRequestUrl,
	scriptResponse,
	type ServeResponse,
} from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import type { BoardWire } from "../card/view.ts";
import { PING_PATH, SNAPSHOT_PATH } from "../card/page-pointer.ts";
import { PAGE_CSS_PATH } from "@gavin-hu/pi-bytefly/lib/surface/page/paths.ts";
import { themeScriptFor } from "@gavin-hu/pi-bytefly/lib/surface/page/theme.ts";
import { THEME_JS_PATH } from "@gavin-hu/pi-bytefly/lib/surface/page/paths.ts";
import { kitModuleSource } from "@gavin-hu/pi-bytefly/lib/surface/page/kit.ts";
import { PAGE_VIEWS, type PageView } from "../view/page.ts";
import { BOARD_KIT_ROUTES } from "../view/kit.ts";

/**
 * The methods this surface serves: the two reads and the stream.
 *
 * `PAGE_METHODS` also carries `POST`, because a page that writes needs it. This one does
 * not, so a write is refused by the envelope — before the token is even read — and the
 * `Allow` header says the truth about what a browser can do here.
 */
const METHODS: readonly string[] = ["GET", "HEAD"];

/** The page's own route for the thing a reader asks for by name: one message, whole. */
const MAIL_PATH = "/api/mail";

/** What a reader is told when the id it named answers nothing — a state, not an error path. */
const GONE = "that message is gone";

/** Everything the router needs from the running page. */
export interface BoardRouterContext {
	/** The session's live Pi theme setting, read for each `/theme.js` request. */
	theme?: () => string | undefined;
	/** Whether a token is this page's. */
	read: (given: string | null) => boolean;
	/** The names this server answers to. */
	hosts: () => readonly string[];
	/** The document for one tab, with an optional initial snapshot island. */
	page: (view: PageView, snapshot?: BoardWire) => Promise<string>;
	/** The client script. */
	script: string;
	/** The page's composed stylesheet. */
	css: string;
	/** The lazy Mails desk script. */
	deskScript: string;
	/** The snapshot the page renders, and the body of the snapshot route, for one viewer. */
	view: (viewer?: string) => Promise<BoardWire>;
}

/**
 * Handle one request. `method`, `rawUrl`, and `headers` are the raw HTTP values.
 */
export async function handleBoardRequest(
	ctx: BoardRouterContext,
	method: string,
	rawUrl: string,
	headers: Record<string, string | string[] | undefined> = {},
): Promise<ServeResponse> {
	const envelope = envelopeRefusal({ method, headers, hosts: ctx.hosts(), allowed: METHODS });
	if (envelope) return envelope;

	const parsed = parseRequestUrl(rawUrl);
	if (!parsed) return jsonError(400, "Malformed request URL.");
	const { pathname, search } = parsed;

	if (pathname === THEME_JS_PATH) return scriptResponse(themeScriptFor(ctx.theme));
	if (pathname === "/app.js") return scriptResponse(ctx.script);
	const kit = kitModuleSource(BOARD_KIT_ROUTES, pathname);
	if (kit !== undefined) return scriptResponse(kit);
	if (pathname === "/desk.js") return scriptResponse(ctx.deskScript);
	if (pathname === PAGE_CSS_PATH) return cssResponse(ctx.css);

	if (!ctx.read(search.get("token"))) return jsonError(403, "Invalid or missing token.");

	// The liveness answer, and nothing else: a session deciding whether this page is alive
	// must not pay for the snapshot, which is a store read and a roster read on the same
	// event loop the probe is racing.
	const viewer = search.get("viewer") || undefined;
	if (pathname === PING_PATH) return jsonResponse(200, { ok: true });
	if (pathname === SNAPSHOT_PATH) return jsonResponse(200, await ctx.view(viewer));
	if (pathname === MAIL_PATH) {
		// The reader: one message the desk lists, with its body whole. A read, so it is a GET, and it can only
		// answer for the mail this page draws — a message past the list's cap is the count the list prints, not a
		// row a reader could have pressed.
		const id = search.get("id");
		const listed = (await ctx.view(viewer)).mail?.items ?? [];
		const found = id === null ? undefined : listed.find((message) => message.id === id);
		if (found === undefined) return jsonError(404, GONE);
		return jsonResponse(200, found);
	}
	if (pathname === "/" || pathname === "/index.html") {
		let snapshot: BoardWire | undefined;
		try {
			snapshot = await ctx.view(viewer);
		} catch {
			// The shell still renders and the stream can recover once the board is readable again.
			snapshot = undefined;
		}
		return {
			status: 200,
			headers: pageHeaders(),
			body: await ctx.page(viewOf(search.get("view")), snapshot),
		};
	}
	if (pathname === "/events") return { status: 200, headers: eventHeaders(), stream: true };
	return jsonError(404, "That page does not exist.");
}

/**
 * The tabs this window answered to before #1689, and the one each is now.
 *
 * A `?view=` link outlives the strip that made it — a note, a peer's message, a bookmark — so the three
 * old addresses keep opening the page they named, mapped onto the two tabs that replaced them: the roster
 * is part of the works now, and `cards` was always the works under a lane-shaped name.
 */
const VIEW_ALIASES: Readonly<Record<string, PageView>> = { cards: "works", roster: "works", mail: "mails" };

/** The tab a `?view=` names; anything else, and no parameter at all, is the works, where the window opens. */
function viewOf(raw: string | null): PageView {
	if (raw === null) return "works";
	const named = VIEW_ALIASES[raw];
	if (named !== undefined) return named;
	return PAGE_VIEWS.find((view) => view === raw) ?? "works";
}
