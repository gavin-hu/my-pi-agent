# lib/stream — how a page stays current

The wire: the server half that knows which pages are listening and what they are told, and the
client half a page's bundle follows. The look is [`../web/`](../web/); the assembly is
[`../page/`](../page/); the module-by-module inventory is the `stream/` row of
[`../README.md`](../../README.md).

Both servers use it — the plan review ([`../../extensions/plan/web/web-router.ts`](../../../extensions/plan/web/web-router.ts))
and file browse ([`packages/pi-bytefly-code/extensions/codebase/transport/browse/router.ts`](../../../../../packages/pi-bytefly-code/extensions/codebase/transport/browse/router.ts))
— and so do the board's and the review page's clients. The stream kit is base-owned and names no
facet: the plan review's stream works in a base-only install, and facet pages (browse, review,
board) bring their own words and lifetimes through it. `stream/` is a surface for a type rather than
a call: [`server.ts`](./server.ts) declares the `EventSink` a route writes, and a surface reaching a
surface is the direction the layer gate allows; what it refuses is the workflow domain reaching either.

## One state machine, the page's words

`liveStream` draws one line for every page: a state machine, and the page's words. `connecting` is a
stream that has not opened; `live` is one that has, which a frame proves as well as an open event;
`reconnecting` is a live one whose connection went while the browser retries by itself; and `dead`
is `attempts` failures in a row with no opening between them — the one state a page answers with
its `⟳ reload`. Counting attempts rather than starting a clock is what makes a blip a word and not a
reload, and a stream that never comes back stops reading as `reconnecting` forever.

The transition table is [`next`](./client.ts), pure: the suite drives every transition with no
socket and no DOM. The shell around it owns the two things a page would otherwise decide for itself
— the stream's URL carries the page's `token` plus any `query` facts such as a board viewer id,
so no page splices a query of its own, and the stream closes on `pagehide`, the one teardown a
browser leaves to the page — and it takes
the page's `words`, `frame` and `attempts` as seams, because what a state says and what a frame
means belong to the page.

`advance` is spliced immediately before `liveStream` in a page's runtime, because the shell folds
each attempt through the table; `bundle()` refuses a page whose runtime lost the one or the other.

## The registry is the server's half

A frame carries only a kind, so the registry is the only thing that knows who is connected. It is
keyed by sink — a page may hold more than one stream — and records a `key`, an optional `token`
and optional per-connection `data` for the caller it belongs to, so a frame for one kind of reader,
or one revoked link, can be addressed without the caller reaching into the map. `broadcast` writes
one payload to every match; `broadcastEach` lets each record personalize its frame (the board
resolves its `viewer` there). Liveness is the sink's own (a write after the end is a no-op), so
the registry never asks the socket whether it is still writable.

**The closed-tab rule is optional, because it is one consumer's meaning rather than a stream's.** A
page that must outlive its tabs — plan's owner page, a view's only reader — passes `lifetime`, and
the registry reports a page that went away after the grace a reload needs. A plain fan-out (a
board's cards, a browse page's tree) passes none of it and arms nothing: what a closed tab means is
the page's business, and a registry that required a lifetime would fit one consumer and no other.
The grace is a race against that reload, so it takes the timer as a seam a test drives by hand.

**The cadence is optional for the same reason.** A page whose content nothing pushes — browse's
status snapshot — passes `tick`, and the registry asks it once per interval while at least one page
is attached, writes that one frame to every page, and parks the interval when the last one leaves.
Review, board and plan all bring their own trigger instead (a comment, a change, a poll), which is
why the tick is a dep rather than a second registry: the "when" belongs to the page, the "who" to
the stream.

## Tests

[`client.test.ts`](./client.test.ts) drives the fold and the shell.
