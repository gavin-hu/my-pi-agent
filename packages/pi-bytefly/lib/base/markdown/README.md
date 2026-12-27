# lib/record/markdown — what the document says

Markdown, read twice and owned once: [`scan.ts`](./scan.ts) finds where a block begins and ends, and
[`inline.ts`](./inline.ts) is the one inline renderer a page's bundle splices. The look is
[`../../surface/web/`](../../surface/web/); the assembly is [`../../surface/page/`](../../surface/page/) — and this directory is a floor: it
turns text into text and reaches nothing that paints or serves it, which the layer gate holds.
The module-by-module inventory is the `base/markdown/` row of [`../../README.md`](../../README.md). The
scan and inline renderer are base-owned and carry no facet vocabulary: plan's review ships in base
and renders through them, while facet pages (code browse, team card notes) import the same modules
from their packs, so the floor works the same in a base-only install or with every facet loaded.

## One block scan, and the pages that draw it

Two surfaces render a Markdown document — the review page (`extensions/plan`) and the browse file
view (`extensions/codebase/view/browse`) — and both need the same answer to "where does a block begin and
end". The review anchors a comment to a source line, so a block is what a person points at; browse
renders a README a file holds, so a block is what a reader sees. `scan.ts` is that one answer: it
splits lines into source-anchored blocks and carries the structure an emitter would otherwise parse
a second time.

The scan is deliberately smaller than CommonMark: the constructs a plan and a README use, with every
block keeping its raw source lines so a caller can render, edit or hash exactly what it read. Blank
lines are blocks of their own, because the review renders no line for one but a comment placed in
blank space resolves through them to the nearest content block.

The structure here is the *document's*, not a page's: a caller with a stricter rendering rule
decides that at its emitter. Browse refuses a table whose delimiter row does not match its header,
and runs one blockquote across a blank line where the scan keeps two blocks — both decisions that
would move an anchor if they lived in the scan.

## One inline renderer, spliced in

Two served pages read Markdown written by a model or a person: the plan review's document and the
board's card notes. Both need the same two answers — what an inline token is, and which target a
link may point at — so `inline.ts` holds one body of each and exports `INLINE_MARKDOWN_JS` for a
bundle to splice. The review page's block half
([`../../../lib/surface/page/markdown-view.ts`](../../../lib/surface/page/markdown-view.ts)) calls
`renderInline` for the text inside a block; the board calls it for each note. A page that writes its
own is how one of them starts accepting a `javascript:` target the other refuses.

The renderer appends a text node or one of four atoms — `code`, `strong`, `em`, `a` — and never
parses markup, so the board's rule that a stored field is never `innerHTML` holds with Markdown in
play. A link is made only when `safeHref` allows the target: `http`, `https`, or `mailto`, no
credentials, and no protocol-relative or disguised relative target, resolved against the page's own
URL at call time.

The body is JavaScript on purpose, like the runtime's: no annotation survives into the string, and
no backtick or `${` may appear in one. It is the inline half only: a card note is one sanitized line,
so inline is the whole of it, and a block is the emitter's own half.

## Tests

[`scan.test.ts`](./scan.test.ts) holds the boundary cases a block has — a fence, a table, a
comment's anchor — and keep `INLINE_MARKDOWN_JS` to what a spliced body may spell.
