/**
 * The reset: what every browser surface must agree on before a page paints anything.
 *
 * Box sizing, links, the focus ring, the skip link and the screen-reader helper. A page inherits
 * these and adds its own rules; a second focus ring here — one that only the keyboard on one page
 * can reach — is the bug this module exists to prevent.
 *
 * `hidden` is the one rule that is not in here: it is served outside the sheet's layers, because an
 * important declaration in a layer beats an unlayered one and a page's printed un-hide of a hidden
 * block has to win. {@link WEB_HIDDEN_CSS} carries it, and `sheet.ts` is its one site.
 */

/** The attribute on `<html>`: `"keyboard"` or `"pointer"`. */
export const MODALITY_ATTR = "data-modality";

/**
 * `hidden`, and the reason it is not in the reset layer: importance outranks every normal
 * declaration — an inline `style.display` included — and a page's answer to print is an important
 * rule in a later layer, which is the one thing that must still beat it.
 */
export const WEB_HIDDEN_CSS = "[hidden]{display:none!important}";

// Every focusable element gets the same ring; components must not re-declare
// their own, so the keyboard affordance cannot disappear surface by surface.
// The keyboard modality adds :focus, so a script focus after a key shows the ring.
export const WEB_RESET_CSS = `html,body{margin:0}
*{box-sizing:border-box}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}
a:focus-visible,button:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible,[tabindex]:focus-visible,html[${MODALITY_ATTR}="keyboard"] :focus{outline:var(--focus-ring) solid var(--accent);outline-offset:2px}
.skip{position:absolute;left:-9999px;top:0;z-index:3;padding:var(--space-2) var(--space-4);background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:var(--radius-md)}
.skip:focus{left:var(--space-3);top:var(--space-3)}
.sr-only{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}`;
