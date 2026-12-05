/**
 * The document: a Markdown body in the UI face, with rule-only structure and one measure so a plan
 * is not an 1,800px line.
 *
 * The task checkbox is drawn rather than left native: a disabled native checkbox is UA gray in both
 * themes, so the done state could not carry the success colour.
 */
export const WEB_PROSE_CSS = `/* The document is prose in the UI face: sans headings with a weight step instead of a rail glyph,
   rule-only rows, and one measure so a plan is not an 1,800px line. */
.bf-md{min-width:0;min-height:0;max-width:var(--measure-prose);overflow:auto;padding:6px var(--space-5) var(--space-5);line-height:var(--lh-relaxed);overflow-wrap:anywhere}
.bf-md>*:first-child{margin-top:0}
.bf-md h1,.bf-md h2,.bf-md h3,.bf-md h4,.bf-md h5,.bf-md h6{margin:1.2em 0 .5em;font-family:var(--font-ui);letter-spacing:-.01em;line-height:var(--lh-tight)}
.bf-md h1{font-size:1.4em;font-weight:var(--fw-semibold)}
.bf-md h2{font-size:1.2em;font-weight:var(--fw-semibold)}
.bf-md h3{font-size:1.05em;font-weight:var(--fw-medium);color:var(--muted)}
.bf-md p,.bf-md ul,.bf-md ol,.bf-md blockquote,.bf-md table,.bf-md pre{margin:0 0 1em}
.bf-md ul,.bf-md ol{padding-left:1.4em}
.bf-md li{margin:.25em 0}
.bf-md code{font-family:var(--font-mono);font-size:.9em;background:var(--surface);padding:.1em .35em}
.bf-md pre{border:0;border-left:2px solid var(--border);padding:var(--space-3) var(--space-4);overflow:auto;background:var(--surface);font:var(--fs-code)/1.55 var(--font-mono);tab-size:4}
.bf-md pre code{background:none;padding:0}
.bf-md blockquote{margin-left:0;padding-left:1em;border-left:2px solid var(--dim);color:var(--muted)}
.bf-md li.task{list-style:none;margin-left:-1.2em}
/* The boxes are drawn rather than left native: a disabled native checkbox is UA
   gray in both themes, so the done state could not carry the success colour. */
.bf-md .md-check{appearance:none;-webkit-appearance:none;width:13px;height:13px;margin:0 6px 0 0;border:1px solid var(--border-strong);border-radius:1px;background:var(--canvas);vertical-align:-2px}
.bf-md .md-check:checked{border-color:var(--success);background:var(--success) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3.5 8.5l3 3 6-7' fill='none' stroke='%23fff' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/11px 11px no-repeat}
.bf-md .md-check:disabled{opacity:1}
.bf-md table{margin:0;border-collapse:collapse;table-layout:auto;width:auto;font-size:var(--fs-sm)}
.bf-md .md-table-frame{position:relative}
.bf-md .md-table-wrap{overflow-x:auto;margin:0 0 1em}
.bf-md th,.bf-md td{border:0;border-bottom:1px solid var(--border);padding:5px 10px;text-align:left;vertical-align:top;overflow-wrap:break-word}
.bf-md thead th{border-bottom:2px solid var(--border);font:var(--fw-medium) var(--fs-xs) var(--font-ui);color:var(--muted)}
.bf-md th{white-space:nowrap}
.bf-md th code,.bf-md td code{white-space:nowrap}
.bf-md .md-left{text-align:left}
.bf-md .md-center{text-align:center}
.bf-md .md-right{text-align:right}
.bf-md img{max-width:100%;height:auto;border-radius:var(--radius-sm)}
.bf-md hr{border:0;border-top:1px solid var(--border);margin:1.4em 0}
.bf-md details{margin:0 0 1em}
.bf-md summary{cursor:pointer;font-weight:var(--fw-medium)}
.bf-md figure{margin:0 0 1em}
.bf-md figcaption{color:var(--muted);font-size:var(--fs-sm)}
.bf-md kbd{font:var(--fs-xs) var(--font-mono);color:var(--text)}
.bf-md mark{background:var(--accent-soft);color:inherit;padding:0 .1em}
.bf-md abbr[title]{text-decoration:underline dotted;cursor:help}
.bf-md sub,.bf-md sup{font-size:.75em;line-height:0}`;
